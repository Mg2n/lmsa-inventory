-- =====================================================================
-- 3D store map (2026-12-05): which shelf code sits on which fixture slot of
-- the 3D model (slot ids come from web/src/lib/storeLayout.ts, e.g.
-- RIGHT-3, BACK-SHOE-2). Admins place codes by tapping the model; everyone
-- signed in reads the map.
-- =====================================================================
create table public.store_layout_slots (
  slot_id       text primary key,
  location_code text not null unique,
  updated_by    uuid references public.profiles (id) on delete set null,
  updated_at    timestamptz not null default now()
);
alter table public.store_layout_slots enable row level security;
create policy store_layout_slots_read on public.store_layout_slots for select to authenticated using ((select private.is_staff()));
revoke all on public.store_layout_slots from anon;
revoke insert, update, delete, truncate on public.store_layout_slots from authenticated;
grant select on public.store_layout_slots to authenticated;

-- Put a shelf code on a slot (moves it if it was elsewhere); null code clears the slot.
create or replace function public.set_layout_slot(p_slot text, p_code text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  delete from public.store_layout_slots where slot_id = p_slot;
  if coalesce(btrim(p_code), '') <> '' then
    if not exists (select 1 from public.locations where code = upper(btrim(p_code))) then
      raise exception 'unknown shelf code %', p_code using errcode = 'P0002';
    end if;
    delete from public.store_layout_slots where location_code = upper(btrim(p_code));
    insert into public.store_layout_slots (slot_id, location_code, updated_by) values (p_slot, upper(btrim(p_code)), auth.uid());
  end if;
end $$;
revoke execute on function public.set_layout_slot(text, text) from public, anon;
grant execute on function public.set_layout_slot(text, text) to authenticated;

-- starting guess, corrected by tapping in the 3D view
insert into public.store_layout_slots (slot_id, location_code)
select v.slot, v.code from (values
  ('LEFT-1', 'C1'), ('LEFT-3', 'C3'), ('LEFT-4', 'C4'), ('LEFT-6', 'C6'),
  ('RIGHT-1', 'B1'), ('RIGHT-2', 'B2'), ('RIGHT-3', 'B3'), ('RIGHT-4', 'B4'), ('RIGHT-5', 'B5'), ('RIGHT-6', 'B6'),
  ('BACK-SHOE-1', 'A1')) v(slot, code)
where exists (select 1 from public.locations l where l.code = v.code)
on conflict do nothing;
