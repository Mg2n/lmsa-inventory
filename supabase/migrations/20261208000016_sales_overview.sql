-- Read-only KPI summary for the overview dashboard (admin only).
-- Period is [p_from, p_to] in store days (Asia/Riyadh). Also returns the previous
-- period of the same length so the UI can show +/- change.
create or replace function public.sales_overview(p_from date, p_to date, p_whsno text default null)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with span as (
    select p_from as d0, p_to as d1, (p_to - p_from + 1) as days,
           (p_from::timestamp at time zone 'Asia/Riyadh') as t0,
           ((p_to + 1)::timestamp at time zone 'Asia/Riyadh') as t1,
           ((p_from - (p_to - p_from + 1))::timestamp at time zone 'Asia/Riyadh') as pt0
  ), h as (
    select h.brnid, h.gltype, h.vouno, h.whsno, h.voudate, h.invnetamt, h.taxtotal, h.disctotal,
           (h.voudate at time zone 'Asia/Riyadh') as local_at,
           h.voudate >= span.t0 as cur,
           coalesce((select sum(l.saleqty) from public.erp_sales_lines l
                      where l.brnid = h.brnid and l.gltype = h.gltype and l.vouno = h.vouno), 0) as qty
    from public.erp_sales_heads h, span
    where private.is_admin() and h.is_active
      and h.voudate >= span.pt0 and h.voudate < span.t1
      and (p_whsno is null or h.whsno = p_whsno)
  ), k as (
    select cur,
           coalesce(sum(invnetamt) filter (where gltype <> '108'), 0) as sales_net,
           coalesce(sum(invnetamt) filter (where gltype = '108'), 0) as returns_net,
           count(*) filter (where gltype <> '108') as bills,
           count(*) filter (where gltype = '108') as return_bills,
           coalesce(sum(qty) filter (where gltype <> '108'), 0) as qty,
           coalesce(sum(disctotal) filter (where gltype <> '108'), 0) as discount
    from h group by cur
  ), cur_lines as (
    select l.itmcode, l.brnid, sum(l.saleqty) as qty, sum(l.itmtotal) as net
    from public.erp_sales_lines l
    join h on h.brnid = l.brnid and h.gltype = l.gltype and h.vouno = l.vouno
    where h.cur and h.gltype <> '108'
    group by l.itmcode, l.brnid
  ), bucket as (
    select case when (select days from span) > 62 then date_trunc('month', local_at)::date else local_at::date end as b,
           coalesce(sum(invnetamt) filter (where gltype <> '108'), 0) - coalesce(sum(invnetamt) filter (where gltype = '108'), 0) as net,
           count(*) filter (where gltype <> '108') as bills,
           coalesce(sum(qty) filter (where gltype <> '108'), 0) as qty
    from h where cur group by 1
  )
  select jsonb_build_object(
    'days', (select days from span),
    'grain', case when (select days from span) > 62 then 'month' else 'day' end,
    'cur',  coalesce((select to_jsonb(k) - 'cur' from k where cur), '{}'::jsonb),
    'prev', coalesce((select to_jsonb(k) - 'cur' from k where not cur), '{}'::jsonb),
    'series', coalesce((select jsonb_agg(jsonb_build_object('d', b, 'net', net, 'bills', bills, 'qty', qty) order by b) from bucket), '[]'::jsonb),
    'heat', coalesce((select jsonb_agg(jsonb_build_object('dow', dow, 'hr', hr, 'bills', n)) from (
               select extract(dow from local_at)::int as dow, extract(hour from local_at)::int as hr, count(*) as n
               from h where cur and gltype <> '108' group by 1, 2) x), '[]'::jsonb),
    'top_items', coalesce((select jsonb_agg(x) from (
               select c.itmcode, coalesce(p.name_ar, p.name_en, c.itmcode) as name, c.qty, c.net
               from cur_lines c left join public.erp_products p on p.brnid = c.brnid and p.itmcode = c.itmcode
               order by c.qty desc nulls last limit 8) x), '[]'::jsonb),
    'top_categories', coalesce((select jsonb_agg(x) from (
               select coalesce(nullif(btrim(p.category), ''), '—') as name, sum(c.qty) as qty, sum(c.net) as net
               from cur_lines c left join public.erp_products p on p.brnid = c.brnid and p.itmcode = c.itmcode
               group by 1 order by sum(c.net) desc nulls last limit 6) x), '[]'::jsonb),
    'warehouses', coalesce((select jsonb_agg(x order by x.net desc) from (
               select h.whsno, coalesce(wn.name, ew.name) as name,
                      coalesce(sum(h.invnetamt) filter (where h.gltype <> '108'), 0) - coalesce(sum(h.invnetamt) filter (where h.gltype = '108'), 0) as net,
                      count(*) filter (where h.gltype <> '108') as bills
               from h
               left join public.warehouse_names wn on wn.brnid = h.brnid and wn.whsno = h.whsno
               left join public.erp_warehouses ew on ew.brnid = h.brnid and ew.whsno = h.whsno
               where h.cur group by h.whsno, wn.name, ew.name) x), '[]'::jsonb)
  )
$$;

revoke all on function public.sales_overview(date, date, text) from public, anon;
grant execute on function public.sales_overview(date, date, text) to authenticated;
