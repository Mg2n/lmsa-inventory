-- =====================================================================
-- Business day 04:00 -> 04:00 store time (decided 2026-12-03). The shop
-- rings up sales after midnight (bills at 00:18, 01:15), so "today" and the
-- daily review use a business day that starts at 04:00. Bills between
-- 00:00 and 03:59 count for the evening before.
-- =====================================================================
create or replace function private.business_day_start()
returns interval language sql immutable set search_path = ''
as $$ select interval '4 hours' $$;

create or replace function private.business_today()
returns date language sql stable set search_path = ''
as $$ select ((now() at time zone 'Asia/Riyadh') - private.business_day_start())::date $$;

grant execute on function private.business_day_start(), private.business_today() to authenticated;

create or replace function public.sales_daily(p_day date)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with bounds as (
    -- business day: 04:00 to 04:00 store time (bills after midnight belong to the evening before)
    select ((p_day::timestamp + private.business_day_start()) at time zone 'Asia/Riyadh') as t0,
           (((p_day + 1)::timestamp + private.business_day_start()) at time zone 'Asia/Riyadh') as t1
  ), h as (
    select h.*, coalesce((select sum(l.saleqty) from public.erp_sales_lines l
                           where l.brnid = h.brnid and l.gltype = h.gltype and l.vouno = h.vouno), 0) as line_qty
    from public.erp_sales_heads h, bounds
    where private.is_admin() and h.whsno is not null and h.voudate >= bounds.t0 and h.voudate < bounds.t1
  ), keys as (
    select distinct brnid, whsno from h
    union
    select brnid, whsno from public.sales_day_reviews where day = p_day and private.is_admin()
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'brnid', k.brnid, 'whsno', k.whsno, 'name', coalesce(wn.name, ew.name),
      'sales_net',    coalesce((select sum(invnetamt) from h where h.brnid = k.brnid and h.whsno = k.whsno and h.is_active and h.gltype <> '108'), 0),
      'sales_bills',  (select count(*) from h where h.brnid = k.brnid and h.whsno = k.whsno and h.is_active and h.gltype <> '108'),
      'returns_net',  coalesce((select sum(invnetamt) from h where h.brnid = k.brnid and h.whsno = k.whsno and h.is_active and h.gltype = '108'), 0),
      'return_bills', (select count(*) from h where h.brnid = k.brnid and h.whsno = k.whsno and h.is_active and h.gltype = '108'),
      'qty',          coalesce((select sum(line_qty) from h where h.brnid = k.brnid and h.whsno = k.whsno and h.is_active and h.gltype <> '108'), 0),
      'cost',         (select sum(invcostamt) from h where h.brnid = k.brnid and h.whsno = k.whsno and h.is_active and h.gltype <> '108'),
      'profit',       (select sum(case when gltype = '108' then -1 else 1 end * (coalesce(invnetamt, 0) - coalesce(taxtotal, 0) - invcostamt))
                         from h where h.brnid = k.brnid and h.whsno = k.whsno and h.is_active),
      'revenue_ex_tax', (select sum(case when gltype = '108' then -1 else 1 end * (coalesce(invnetamt, 0) - coalesce(taxtotal, 0)))
                         from h where h.brnid = k.brnid and h.whsno = k.whsno and h.is_active),
      'discount',     coalesce((select sum(disctotal) from h where h.brnid = k.brnid and h.whsno = k.whsno and h.is_active and h.gltype <> '108'), 0),
      'cancelled',    (select count(*) from h where h.brnid = k.brnid and h.whsno = k.whsno and not h.is_active),
      'first_at',     (select min(voudate) from h where h.brnid = k.brnid and h.whsno = k.whsno),
      'last_at',      (select max(voudate) from h where h.brnid = k.brnid and h.whsno = k.whsno),
      'review', (select jsonb_build_object('by', coalesce(pr.full_name, pr.email), 'at', r.reviewed_at, 'note', r.note)
                   from public.sales_day_reviews r left join public.profiles pr on pr.id = r.reviewed_by
                  where r.brnid = k.brnid and r.whsno = k.whsno and r.day = p_day))
      order by case when k.whsno ~ '^[0-9]+$' then k.whsno::int end, k.whsno), '[]'::jsonb)
  from keys k
  left join public.warehouse_names wn on wn.brnid = k.brnid and wn.whsno = k.whsno
  left join public.erp_warehouses ew on ew.brnid = k.brnid and ew.whsno = k.whsno
$$;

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

  v_from := (coalesce((a->>'from')::date, private.business_today())::timestamp + private.business_day_start()) at time zone 'Asia/Riyadh';
  v_to := ((coalesce((a->>'to')::date, (a->>'from')::date, private.business_today()) + 1)::timestamp + private.business_day_start()) at time zone 'Asia/Riyadh';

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
    when 'sales_day' then v_out := public.sales_daily(coalesce((a->>'day')::date, private.business_today()));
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

