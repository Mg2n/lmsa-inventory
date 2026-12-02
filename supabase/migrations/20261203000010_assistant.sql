-- =====================================================================
-- Arabic AI assistant (decided 2026-12-03). The model runs on the owner's
-- Mac (Ollama, Qwen3); the app and the Mac only talk through these tables
-- and functions, so nothing on the Mac is exposed to the internet.
--
-- * Users ask via assistant_ask(); the worker (signed in as the dedicated
--   role 'assistant') claims the question, looks data up through
--   assistant_call() WITH THE ASKING USER'S PERMISSIONS (staff: items and
--   shelves; admins also sales/profit), and answers with assistant_reply().
-- * The assistant never changes data. It may attach a *proposal*; the app
--   carries it out under the user's own account after they tap confirm.
-- * Spark Tech stays read-only: "add a product" goes to new_items, a list
--   of products waiting to be entered in Spark Tech.
-- =====================================================================

-- assistant role --------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin', 'staff', 'pending', 'assistant'));

create or replace function private.is_assistant()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(private.my_role() = 'assistant', false) $$;
revoke all on function private.is_assistant() from public, anon;
grant execute on function private.is_assistant() to authenticated;

-- new products waiting to be entered in Spark Tech ------------------------
create table public.new_items (
  id             bigint generated always as identity primary key,
  name           text not null check (length(btrim(name)) between 1 and 200),
  item_type      text,
  color          text,
  size           text,
  qty            numeric,
  note           text,
  status         text not null default 'waiting' check (status in ('waiting', 'entered', 'cancelled')),
  matched_itmcode text,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  done_at        timestamptz
);
alter table public.new_items enable row level security;
create policy new_items_read on public.new_items for select to authenticated using ((select private.is_staff()));
revoke all on public.new_items from anon;
revoke insert, update, delete, truncate on public.new_items from authenticated;
grant select on public.new_items to authenticated;

create or replace function public.add_new_item(p_name text, p_type text default null, p_color text default null,
                                               p_size text default null, p_qty numeric default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare v_id bigint;
begin
  if not private.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.new_items (name, item_type, color, size, qty, note, created_by)
  values (btrim(p_name), nullif(btrim(p_type), ''), nullif(btrim(p_color), ''), nullif(btrim(p_size), ''),
          p_qty, nullif(btrim(p_note), ''), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.set_new_item_status(p_id bigint, p_status text, p_itmcode text default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_status not in ('waiting', 'entered', 'cancelled') then raise exception 'bad status' using errcode = '22023'; end if;
  update public.new_items set status = p_status, matched_itmcode = nullif(btrim(p_itmcode), ''),
         done_at = case when p_status = 'waiting' then null else now() end
   where id = p_id;
end $$;

-- the owner's own product sections (رجالي / نسائي / صيفي ...) ----------------
create table public.sections (
  id         bigint generated always as identity primary key,
  name       text not null unique check (length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);
create table public.product_sections (
  brnid      text not null,
  itmcode    text not null,
  section_id bigint not null references public.sections (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (brnid, itmcode, section_id)
);
create index product_sections_section_idx on public.product_sections (section_id);
alter table public.sections enable row level security;
alter table public.product_sections enable row level security;
create policy sections_read on public.sections for select to authenticated using ((select private.is_staff()));
create policy product_sections_read on public.product_sections for select to authenticated using ((select private.is_staff()));
revoke all on public.sections, public.product_sections from anon;
revoke insert, update, delete, truncate on public.sections, public.product_sections from authenticated;
grant select on public.sections, public.product_sections to authenticated;

-- Replace an item's sections with the given names (creates new section names as needed).
create or replace function public.set_product_sections(p_itmcode text, p_sections text[])
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_brnid text;
begin
  if not private.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  select brnid into v_brnid from public.erp_products where itmcode = p_itmcode order by brnid limit 1;
  if v_brnid is null then raise exception 'unknown item %', p_itmcode using errcode = 'P0002'; end if;
  insert into public.sections (name)
  select distinct btrim(s) from unnest(coalesce(p_sections, '{}')) s where btrim(s) <> ''
  on conflict (name) do nothing;
  delete from public.product_sections where brnid = v_brnid and itmcode = p_itmcode;
  insert into public.product_sections (brnid, itmcode, section_id, created_by)
  select v_brnid, p_itmcode, sc.id, auth.uid() from public.sections sc
   where sc.name in (select btrim(s) from unnest(coalesce(p_sections, '{}')) s)
  on conflict do nothing;
  return coalesce((select jsonb_agg(sc.name order by sc.name) from public.product_sections ps
                     join public.sections sc on sc.id = ps.section_id
                    where ps.brnid = v_brnid and ps.itmcode = p_itmcode), '[]'::jsonb);
end $$;

create or replace function public.product_section_names(p_itmcode text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(sc.name order by sc.name), '[]'::jsonb)
  from public.product_sections ps join public.sections sc on sc.id = ps.section_id
  where ps.itmcode = p_itmcode and private.is_staff()
$$;

-- chat ----------------------------------------------------------------------
create table public.assistant_messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  role            text not null check (role in ('user', 'assistant')),
  content         text not null default '',
  status          text not null default 'pending' check (status in ('pending', 'working', 'done', 'error')),
  proposal        jsonb,
  proposal_status text check (proposal_status in ('proposed', 'confirmed', 'cancelled', 'failed')),
  created_at      timestamptz not null default now(),
  answered_at     timestamptz
);
create index assistant_messages_pending_idx on public.assistant_messages (status, id) where status in ('pending', 'working');
create index assistant_messages_conv_idx on public.assistant_messages (conversation_id, id);
alter table public.assistant_messages enable row level security;
create policy assistant_messages_own on public.assistant_messages for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.assistant_messages from anon;
revoke insert, update, delete, truncate on public.assistant_messages from authenticated;
grant select on public.assistant_messages to authenticated;

create table public.assistant_status (
  id        int primary key default 1 check (id = 1),
  last_seen timestamptz,
  model     text
);
insert into public.assistant_status (id) values (1);
alter table public.assistant_status enable row level security;
revoke all on public.assistant_status from anon, authenticated;

-- user side
create or replace function public.assistant_ask(p_conversation uuid, p_text text)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare v_id bigint;
begin
  if not private.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  if coalesce(length(btrim(p_text)), 0) = 0 or length(p_text) > 2000 then raise exception 'empty or too long' using errcode = '22023'; end if;
  if (select count(*) from public.assistant_messages
       where user_id = auth.uid() and role = 'user' and created_at > now() - interval '10 minutes') >= 40 then
    raise exception 'too many questions, wait a little' using errcode = '54000';
  end if;
  insert into public.assistant_messages (conversation_id, user_id, role, content, status)
  values (p_conversation, auth.uid(), 'user', btrim(p_text), 'pending')
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.assistant_online()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('online', coalesce(last_seen > now() - interval '90 seconds', false), 'last_seen', last_seen, 'model', model)
  from public.assistant_status where id = 1 and private.is_staff()
$$;

create or replace function public.assistant_proposal_done(p_msg bigint, p_status text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_status not in ('confirmed', 'cancelled', 'failed') then raise exception 'bad status' using errcode = '22023'; end if;
  update public.assistant_messages set proposal_status = p_status
   where id = p_msg and user_id = auth.uid() and proposal_status = 'proposed';
end $$;

-- worker side (role 'assistant' only)
create or replace function public.assistant_heartbeat(p_model text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_assistant() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.assistant_status set last_seen = now(), model = left(p_model, 80) where id = 1;
  -- questions stuck for >3 minutes (worker restarted mid-answer) are reported as errors
  with stuck as (
    update public.assistant_messages set status = 'error', answered_at = now()
     where role = 'user' and status = 'working' and created_at < now() - interval '3 minutes'
    returning conversation_id, user_id)
  insert into public.assistant_messages (conversation_id, user_id, role, content, status, answered_at)
  select conversation_id, user_id, 'assistant', 'عذراً، تعذّر إكمال الإجابة. حاول مرة أخرى.', 'error', now() from stuck;
end $$;

create or replace function public.assistant_claim()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare m record; v_name text; v_role text;
begin
  if not private.is_assistant() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into m from public.assistant_messages
   where role = 'user' and status = 'pending' order by id limit 1 for update skip locked;
  if m.id is null then return null; end if;
  update public.assistant_messages set status = 'working' where id = m.id;
  select coalesce(full_name, email), role into v_name, v_role from public.profiles where id = m.user_id;
  return jsonb_build_object(
    'id', m.id, 'conversation_id', m.conversation_id, 'text', m.content,
    'requester', jsonb_build_object('name', v_name, 'role', v_role),
    'history', coalesce((select jsonb_agg(jsonb_build_object('role', h.role, 'content', h.content) order by h.id)
                         from (select * from public.assistant_messages
                                where conversation_id = m.conversation_id and id < m.id and status in ('done', 'error')
                                order by id desc limit 10) h), '[]'::jsonb));
end $$;

create or replace function public.assistant_reply(p_msg bigint, p_content text, p_proposal jsonb default null, p_error boolean default false)
returns void language plpgsql security definer set search_path = ''
as $$
declare m record;
begin
  if not private.is_assistant() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into m from public.assistant_messages where id = p_msg and role = 'user' and status = 'working';
  if m.id is null then raise exception 'message % is not being answered', p_msg using errcode = 'P0002'; end if;
  if p_proposal is not null and coalesce(p_proposal->>'type', '') not in
       ('assign_location', 'move_location', 'set_location_qty', 'review_day', 'add_new_item', 'set_sections') then
    p_proposal := null;
  end if;
  update public.assistant_messages set status = case when p_error then 'error' else 'done' end, answered_at = now() where id = m.id;
  insert into public.assistant_messages (conversation_id, user_id, role, content, status, proposal, proposal_status, answered_at)
  values (m.conversation_id, m.user_id, 'assistant', left(coalesce(p_content, ''), 6000),
          case when p_error then 'error' else 'done' end, p_proposal,
          case when p_proposal is null then null else 'proposed' end, now());
end $$;

-- Read tools for the worker. They run WITH THE ASKING USER'S PERMISSIONS:
-- the JWT claims are switched to the requester for this call only.
create or replace function public.assistant_call(p_msg bigint, p_tool text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid; v_role text; v_old text; v_old_sub text; v_out jsonb; v_loc uuid;
  v_from timestamptz; v_to timestamptz;
  a jsonb := coalesce(p_args, '{}'::jsonb);
begin
  if not private.is_assistant() then raise exception 'not allowed' using errcode = '42501'; end if;
  select user_id into v_user from public.assistant_messages where id = p_msg and role = 'user' and status = 'working';
  if v_user is null then raise exception 'message % is not being answered', p_msg using errcode = 'P0002'; end if;
  select role into v_role from public.profiles where id = v_user;
  if v_role not in ('admin', 'staff') then return jsonb_build_object('error', 'هذا الحساب غير مفعّل'); end if;
  if p_tool in ('sales_day', 'sales_bills', 'top_items') and v_role <> 'admin' then
    return jsonb_build_object('error', 'بيانات المبيعات والأرباح متاحة للمدير فقط');
  end if;

  v_old := current_setting('request.jwt.claims', true);
  v_old_sub := current_setting('request.jwt.claim.sub', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user::text, true);

  v_from := coalesce((a->>'from')::date, (now() at time zone 'Asia/Riyadh')::date)::timestamp at time zone 'Asia/Riyadh';
  v_to := (coalesce((a->>'to')::date, (a->>'from')::date, (now() at time zone 'Asia/Riyadh')::date) + 1)::timestamp at time zone 'Asia/Riyadh';

  case p_tool
    when 'lookup_barcode' then v_out := public.lookup_barcode(a->>'code');
    when 'search_products' then
      select coalesce(jsonb_agg(jsonb_build_object('itmcode', s.itmcode, 'name_ar', s.name_ar, 'qty', s.total_qty,
               'price', s.sale_price, 'shelves', s.location_codes, 'negative', s.negative_stock)), '[]'::jsonb)
        into v_out
        from (select * from public.search_products(a->>'query', nullif(a->>'filter', '')) limit 15) s;
    when 'get_product' then
      v_out := public.get_product(a->>'itmcode');
      if v_out is not null then v_out := v_out || jsonb_build_object('sections', public.product_section_names(a->>'itmcode')); end if;
    when 'shelf_contents' then
      select id into v_loc from public.locations where code = upper(btrim(a->>'code'));
      v_out := case when v_loc is null then jsonb_build_object('error', 'لا يوجد رف بهذا الرمز')
                    else jsonb_build_object('shelf', upper(btrim(a->>'code')), 'items', public.location_contents(v_loc)) end;
    when 'list_shelves' then
      select coalesce(jsonb_agg(code order by code), '[]'::jsonb) into v_out from public.locations where is_active;
    when 'stock_summary' then v_out := public.product_counts() || jsonb_build_object('last_sync', public.last_sync()->'last_ok_at');
    when 'sales_day' then v_out := public.sales_daily(coalesce((a->>'day')::date, (now() at time zone 'Asia/Riyadh')::date));
    when 'sales_bills' then
      v_out := public.sales_bills(v_from, v_to, nullif(a->>'whsno', ''), nullif(a->>'itmcode', ''), nullif(a->>'gltype', ''),
                                  least(coalesce((a->>'limit')::int, 10), 20), 0);
    when 'top_items' then
      select coalesce(jsonb_agg(t order by t.qty desc), '[]'::jsonb) into v_out from (
        select l.itmcode, max(p.name_ar) as name_ar,
               sum(case when h.gltype = '108' then -l.saleqty else l.saleqty end) as qty,
               round(sum(case when h.gltype = '108' then -1 else 1 end * coalesce(l.itmtotal, 0))::numeric, 2) as revenue
          from public.erp_sales_lines l
          join public.erp_sales_heads h on h.brnid = l.brnid and h.gltype = l.gltype and h.vouno = l.vouno
          left join public.erp_products p on p.brnid = l.brnid and p.itmcode = l.itmcode
         where h.is_active and h.voudate >= v_from and h.voudate < v_to
           and (nullif(a->>'whsno', '') is null or h.whsno = a->>'whsno')
         group by l.itmcode order by 3 desc limit least(coalesce((a->>'limit')::int, 10), 25)) t;
    when 'new_items' then
      select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'type', n.item_type, 'color', n.color,
               'size', n.size, 'qty', n.qty, 'status', n.status, 'created_at', n.created_at) order by n.id desc), '[]'::jsonb)
        into v_out from (select * from public.new_items where status = coalesce(nullif(a->>'status', ''), 'waiting') order by id desc limit 30) n;
    when 'items_in_section' then
      select coalesce(jsonb_agg(jsonb_build_object('itmcode', ps.itmcode, 'name_ar', p.name_ar) order by p.name_ar), '[]'::jsonb)
        into v_out
        from public.product_sections ps join public.sections sc on sc.id = ps.section_id
        left join public.erp_products p on p.brnid = ps.brnid and p.itmcode = ps.itmcode
       where sc.name = btrim(a->>'section');
    when 'list_sections' then
      select coalesce(jsonb_agg(jsonb_build_object('name', sc.name, 'items', (select count(*) from public.product_sections ps where ps.section_id = sc.id)) order by sc.name), '[]'::jsonb)
        into v_out from public.sections sc;
    else
      v_out := jsonb_build_object('error', 'unknown tool ' || p_tool);
  end case;

  perform set_config('request.jwt.claims', coalesce(v_old, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_old_sub, ''), true);
  return coalesce(v_out, 'null'::jsonb);
end $$;

revoke execute on function public.add_new_item(text, text, text, text, numeric, text), public.set_new_item_status(bigint, text, text),
  public.set_product_sections(text, text[]), public.product_section_names(text), public.assistant_ask(uuid, text),
  public.assistant_online(), public.assistant_proposal_done(bigint, text), public.assistant_heartbeat(text),
  public.assistant_claim(), public.assistant_reply(bigint, text, jsonb, boolean), public.assistant_call(bigint, text, jsonb)
  from public, anon;
grant execute on function public.add_new_item(text, text, text, text, numeric, text), public.set_new_item_status(bigint, text, text),
  public.set_product_sections(text, text[]), public.product_section_names(text), public.assistant_ask(uuid, text),
  public.assistant_online(), public.assistant_proposal_done(bigint, text), public.assistant_heartbeat(text),
  public.assistant_claim(), public.assistant_reply(bigint, text, jsonb, boolean), public.assistant_call(bigint, text, jsonb)
  to authenticated;

-- Product names for the assistant's local semantic search (names only; asker must be staff).
create or replace function public.assistant_catalog(p_msg bigint)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_role text;
begin
  if not private.is_assistant() then raise exception 'not allowed' using errcode = '42501'; end if;
  select p.role into v_role from public.assistant_messages m join public.profiles p on p.id = m.user_id
   where m.id = p_msg and m.role = 'user' and m.status = 'working';
  if v_role is null or v_role not in ('admin', 'staff') then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('itmcode', itmcode, 'name_ar', name_ar, 'name_en', name_en))
                     from public.erp_products), '[]'::jsonb);
end $$;
revoke execute on function public.assistant_catalog(bigint) from public, anon;
grant execute on function public.assistant_catalog(bigint) to authenticated;
