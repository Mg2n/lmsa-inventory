-- =====================================================================
-- Every account works in one branch (Spark Tech warehouse, WHSNO).
--  * admins switch their own branch in the profile page
--  * employees are put in a branch by an admin and cannot change it
-- Stock, shelves, the 3D layout and new items follow the account's branch.
-- Everything that exists today belongs to warehouse 3 "فرع عريجا".
-- =====================================================================

alter table public.profiles add column whsno text not null default '3';
comment on column public.profiles.whsno is 'Branch this account works in (Spark Tech WHSNO).';

create or replace function private.my_whsno()
returns text language sql stable security definer set search_path = ''
as $$ select coalesce((select whsno from public.profiles where id = auth.uid()), '3') $$;
revoke all on function private.my_whsno() from public, anon;
grant execute on function private.my_whsno() to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Branch list + assigning accounts
-- ---------------------------------------------------------------------
create or replace function public.branches()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'brnid', w.brnid, 'whsno', w.whsno, 'name', coalesce(wn.name, ew.name),
           'has_sales', exists (select 1 from public.erp_sales_heads h where h.whsno = w.whsno))
           order by lpad(w.whsno, 10, '0')), '[]'::jsonb)
  from (select distinct brnid, whsno from public.erp_stock) w
  left join public.warehouse_names wn on wn.brnid = w.brnid and wn.whsno = w.whsno
  left join public.erp_warehouses  ew on ew.brnid = w.brnid and ew.whsno = w.whsno
  where private.is_staff()
$$;
revoke all on function public.branches() from public, anon;
grant execute on function public.branches() to authenticated;

create or replace function public.set_user_branch(p_user_id uuid, p_whsno text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.erp_stock where whsno = p_whsno) then
    raise exception 'unknown branch %', p_whsno using errcode = 'P0002';
  end if;
  update public.profiles set whsno = p_whsno where id = p_user_id;
  if not found then raise exception 'unknown user' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.set_user_branch(uuid, text) from public, anon;
grant execute on function public.set_user_branch(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Branch column on the store's own tables
-- ---------------------------------------------------------------------
alter table public.locations          add column whsno text not null default '3';
alter table public.store_layout_slots add column whsno text not null default '3';
alter table public.store_items        add column whsno text not null default '3';
alter table public.new_items          add column whsno text not null default '3';
alter table public.locations          alter column whsno set default private.my_whsno();
alter table public.store_layout_slots alter column whsno set default private.my_whsno();
alter table public.store_items        alter column whsno set default private.my_whsno();
alter table public.new_items          alter column whsno set default private.my_whsno();

-- the same shelf code / slot may exist in several branches
-- (the old unique (code) goes away in the next migration, with the new app version)
alter table public.locations          add constraint locations_whsno_code_key unique (whsno, code);
alter table public.store_layout_slots drop constraint store_layout_slots_pkey;
alter table public.store_layout_slots add primary key (whsno, slot_id);
alter table public.store_layout_slots drop constraint store_layout_slots_location_code_key;
alter table public.store_layout_slots add constraint store_layout_slots_whsno_code_key unique (whsno, location_code);
alter table public.store_items        drop constraint store_items_slot_id_pos_key;
alter table public.store_items        add constraint store_items_whsno_slot_pos_key unique (whsno, slot_id, pos);

-- ---------------------------------------------------------------------
-- RLS: staff see their branch only. Admins also see the stock rows of every
-- branch (the quantity check page); shelves follow the branch they picked.
-- ---------------------------------------------------------------------
alter policy erp_stock_read on public.erp_stock
  using ((select private.is_admin()) or ((select private.is_staff()) and whsno = (select private.my_whsno())));

alter policy locations_read   on public.locations using ((select private.is_staff()) and whsno = (select private.my_whsno()));
alter policy locations_insert on public.locations with check ((select private.is_admin()) and whsno = (select private.my_whsno()));
alter policy locations_update on public.locations using ((select private.is_admin()) and whsno = (select private.my_whsno()))
  with check ((select private.is_admin()) and whsno = (select private.my_whsno()));
alter policy locations_delete on public.locations using ((select private.is_admin()) and whsno = (select private.my_whsno()));

-- the sub-selects go through the policy on locations, so they are branch-limited too
alter policy product_locations_read on public.product_locations
  using ((select private.is_staff()) and location_id in (select id from public.locations));
alter policy location_movements_read on public.location_movements
  using ((select private.is_admin()) or ((select private.is_staff())
         and (to_location_id in (select id from public.locations) or from_location_id in (select id from public.locations))));

alter policy store_layout_slots_read on public.store_layout_slots using ((select private.is_staff()) and whsno = (select private.my_whsno()));
alter policy store_items_read        on public.store_items        using ((select private.is_staff()) and whsno = (select private.my_whsno()));
alter policy new_items_read          on public.new_items          using ((select private.is_staff()) and whsno = (select private.my_whsno()));

-- The location RPCs are SECURITY DEFINER (they skip RLS), so one trigger stops
-- every one of them from touching another branch's shelf.
create or replace function private.guard_location_branch()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_loc uuid := case when tg_op = 'DELETE' then old.location_id else new.location_id end;
begin
  if auth.uid() is not null
     and (select whsno from public.locations where id = v_loc) is distinct from private.my_whsno() then
    raise exception 'not allowed: shelf belongs to another branch' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function private.guard_location_branch() from public, anon, authenticated;
create trigger product_locations_branch_guard
  before insert or update or delete on public.product_locations
  for each row execute function private.guard_location_branch();

-- ---------------------------------------------------------------------
-- Quantities: the signed-in account's branch (was: the stock_warehouses list)
-- ---------------------------------------------------------------------
create or replace view public.v_store_stock with (security_invoker = true) as
select s.* from public.erp_stock s where s.whsno = (select private.my_whsno());
comment on table public.stock_warehouses is 'No longer used: quantities follow profiles.whsno (2026-12-11).';

create or replace view public.v_products with (security_invoker = true) as
with s as (
  select itmcode, sum(qty_computed) as total_qty, sum(reserved_qty) as reserved_qty
  from public.v_store_stock group by itmcode
), l as (
  select pl.itmcode, sum(pl.qty) as located_qty, count(*) as location_count,
         string_agg(loc.code || ':' || trim_scale(pl.qty)::text, ' ' order by loc.code) as location_codes
  from public.product_locations pl join public.locations loc on loc.id = pl.location_id
  where loc.whsno = (select private.my_whsno())
  group by pl.itmcode
), b as (
  select itmcode, min(barcode_norm) as barcode, string_agg(barcode_norm, ' ') as barcodes
  from public.erp_barcodes group by itmcode
)
select p.brnid, p.itmcode, p.name_ar, p.name_en, p.category, p.subcategory, p.item_group,
       p.sale_price, p.reorder_level, p.is_active, p.is_stopped, p.synced_at,
       coalesce(s.total_qty, 0)      as total_qty,
       coalesce(s.reserved_qty, 0)   as reserved_qty,
       coalesce(l.located_qty, 0)    as located_qty,
       coalesce(l.location_count, 0) as location_count,
       l.location_codes,
       b.barcode, b.barcodes,
       (coalesce(l.location_count, 0) = 0)                                         as no_location,
       (coalesce(s.total_qty, 0) < 0)                                              as negative_stock,
       (coalesce(p.reorder_level, 0) > 0 and coalesce(s.total_qty, 0) < p.reorder_level) as below_reorder,
       (coalesce(l.location_count, 0) > 0 and coalesce(l.located_qty, 0) <> coalesce(s.total_qty, 0)) as mismatch
from public.erp_products p
left join s on s.itmcode = p.itmcode
left join l on l.itmcode = p.itmcode
left join b on b.itmcode = p.itmcode;

-- ---------------------------------------------------------------------
-- Functions that look shelves up by code (or bypass RLS): limit to the branch.
-- Patched in place; each replacement must match or the migration fails.
-- ---------------------------------------------------------------------
do $do$
declare
  r record; d text; n text;
begin
  for r in select * from (values
    ('private.product_json(text)',
     'where pl.itmcode = p.itmcode) l on true',
     'where pl.itmcode = p.itmcode and loc.whsno = private.my_whsno()) l on true'),
    ('public.assistant_call(bigint,text,jsonb)',
     'where code = upper(btrim(a->>''code''));',
     'where code = upper(btrim(a->>''code'')) and whsno = private.my_whsno();'),
    ('public.assistant_call(bigint,text,jsonb)',
     'from public.locations where is_active;',
     'from public.locations where is_active and whsno = private.my_whsno();'),
    ('public.assistant_call(bigint,text,jsonb)',
     'from public.new_items where status = coalesce(nullif(a->>''status'', ''''), ''waiting'')',
     'from public.new_items where whsno = private.my_whsno() and status = coalesce(nullif(a->>''status'', ''''), ''waiting'')'),
    ('public.set_new_item_status(bigint,text,text)',
     'where id = p_id;',
     'where id = p_id and whsno = private.my_whsno();'),
    ('public.set_layout_slot(text,text)',
     'delete from public.store_layout_slots where slot_id = p_slot;',
     'delete from public.store_layout_slots where slot_id = p_slot and whsno = private.my_whsno();'),
    ('public.set_layout_slot(text,text)',
     'from public.locations where code = upper(btrim(p_code)))',
     'from public.locations where code = upper(btrim(p_code)) and whsno = private.my_whsno())'),
    ('public.set_layout_slot(text,text)',
     'where location_code = upper(btrim(p_code));',
     'where location_code = upper(btrim(p_code)) and whsno = private.my_whsno();'),
    ('public.add_store_item(text,integer,text,text,text,text,numeric,text)',
     'from public.store_layout_slots where slot_id = p_slot;',
     'from public.store_layout_slots where slot_id = p_slot and whsno = private.my_whsno();'),
    ('public.add_store_item(text,integer,text,text,text,text,numeric,text)',
     'from public.locations where code = v_code;',
     'from public.locations where code = v_code and whsno = private.my_whsno();'),
    ('public.remove_store_item(bigint)',
     'select * into it from public.store_items where id = p_id;',
     'select * into it from public.store_items where id = p_id and whsno = private.my_whsno();'),
    ('public.remove_store_item(bigint)',
     'from public.store_layout_slots where slot_id = it.slot_id;',
     'from public.store_layout_slots where slot_id = it.slot_id and whsno = it.whsno;'),
    ('public.remove_store_item(bigint)',
     'from public.locations where code = v_code;',
     'from public.locations where code = v_code and whsno = it.whsno;')
  ) as x(fn, a, b) loop
    d := pg_get_functiondef(r.fn::regprocedure);
    n := replace(d, r.a, r.b);
    if n = d then raise exception 'patch did not match in %: %', r.fn, r.a; end if;
    execute n;
  end loop;
end $do$;
