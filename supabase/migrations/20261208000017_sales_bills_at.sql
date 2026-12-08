-- Bills in a period, optionally only those on a weekday (0 = Sunday) and/or hour
-- (store time, Asia/Riyadh). Used by the overview's peak-hours grid. Read-only, admin only.
create or replace function public.sales_bills_at(
  p_from date, p_to date, p_dow int default null, p_hr int default null,
  p_whsno text default null, p_limit int default 100)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with b as (
    select h.*, (h.voudate at time zone 'Asia/Riyadh') as local_at
    from public.erp_sales_heads h
    where private.is_admin()
      and h.voudate >= (p_from::timestamp at time zone 'Asia/Riyadh')
      and h.voudate < ((p_to + 1)::timestamp at time zone 'Asia/Riyadh')
      and (p_whsno is null or h.whsno = p_whsno)
  ), f as (
    select * from b
    where (p_dow is null or extract(dow from local_at)::int = p_dow)
      and (p_hr is null or extract(hour from local_at)::int = p_hr)
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'net', (select coalesce(sum(invnetamt) filter (where is_active and gltype <> '108'), 0)
                 - coalesce(sum(invnetamt) filter (where is_active and gltype = '108'), 0) from f),
    'bills', coalesce((select jsonb_agg(x order by x.voudate desc) from (
      select f.gltype, f.vouno, f.voudate, f.whsno, coalesce(wn.name, ew.name) as whs_name, f.invnetamt, f.is_active,
             coalesce((select sum(l.saleqty) from public.erp_sales_lines l
                        where l.brnid = f.brnid and l.gltype = f.gltype and l.vouno = f.vouno), 0) as invqty
      from f
      left join public.warehouse_names wn on wn.brnid = f.brnid and wn.whsno = f.whsno
      left join public.erp_warehouses ew on ew.brnid = f.brnid and ew.whsno = f.whsno
      order by f.voudate desc
      limit least(greatest(p_limit, 1), 300)) x), '[]'::jsonb))
$$;

revoke all on function public.sales_bills_at(date, date, int, int, text, int) from public, anon;
grant execute on function public.sales_bills_at(date, date, int, int, text, int) to authenticated;
