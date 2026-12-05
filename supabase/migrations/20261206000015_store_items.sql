-- =====================================================================
-- Items placed in the 3D store (2026-12-06). The model starts empty (glass
-- placeholders); staff tap a spot, scan the item's barcode and photograph
-- it, and the item appears there in its real colour. Unlimited per fixture.
-- Placing an item on a fixture that has a shelf code also adds the quantity
-- to that shelf (product_locations), so the rest of the app stays in step.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-item-photos', 'store-item-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false;
create policy store_item_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'store-item-photos' and (select private.is_staff()));
create policy store_item_photos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'store-item-photos' and (select private.is_staff()));

create table public.store_items (
  id          bigint generated always as identity primary key,
  slot_id     text not null,
  pos         int not null check (pos >= 0),
  itmcode     text not null,
  barcode     text,
  kind        text not null check (kind in ('hoodie', 'tee', 'jacket', 'pants', 'cap', 'shoe', 'bag', 'other')),
  color       text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  qty         numeric not null default 1 check (qty > 0),
  photo_path  text,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (slot_id, pos)
);
create index store_items_item_idx on public.store_items (itmcode);
alter table public.store_items enable row level security;
create policy store_items_read on public.store_items for select to authenticated using ((select private.is_staff()));
revoke all on public.store_items from anon;
revoke insert, update, delete, truncate on public.store_items from authenticated;
grant select on public.store_items to authenticated;

create or replace function public.add_store_item(p_slot text, p_pos int, p_itmcode text, p_barcode text, p_kind text,
                                                 p_color text, p_qty numeric default 1, p_photo_path text default null)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare v_id bigint; v_code text; v_loc uuid;
begin
  if not private.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.erp_products where itmcode = p_itmcode) then
    raise exception 'unknown item %', p_itmcode using errcode = 'P0002';
  end if;
  if p_photo_path is not null and not exists (select 1 from storage.objects where bucket_id = 'store-item-photos' and name = p_photo_path) then
    raise exception 'photo not uploaded' using errcode = '22023';
  end if;
  insert into public.store_items (slot_id, pos, itmcode, barcode, kind, color, qty, photo_path, created_by)
  values (p_slot, p_pos, p_itmcode, nullif(btrim(p_barcode), ''), p_kind, lower(p_color), coalesce(p_qty, 1), p_photo_path, auth.uid())
  returning id into v_id;
  -- keep shelf quantities in step when this fixture has a shelf code
  select location_code into v_code from public.store_layout_slots where slot_id = p_slot;
  if v_code is not null then
    select id into v_loc from public.locations where code = v_code;
    if v_loc is not null then
      perform public.add_product_location(p_itmcode, v_loc, coalesce(p_qty, 1), 'store-3d');
    end if;
  end if;
  return v_id;
end $$;

create or replace function public.remove_store_item(p_id bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare it record; v_code text; v_loc uuid;
begin
  if not private.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into it from public.store_items where id = p_id;
  if it.id is null then return; end if;
  delete from public.store_items where id = p_id;
  select location_code into v_code from public.store_layout_slots where slot_id = it.slot_id;
  if v_code is not null then
    select id into v_loc from public.locations where code = v_code;
    if v_loc is not null and exists (select 1 from public.product_locations where itmcode = it.itmcode and location_id = v_loc) then
      perform public.add_product_location(it.itmcode, v_loc, -least(it.qty,
        (select qty from public.product_locations where itmcode = it.itmcode and location_id = v_loc)), 'store-3d remove');
    end if;
  end if;
end $$;

revoke execute on function public.add_store_item(text, int, text, text, text, text, numeric, text), public.remove_store_item(bigint) from public, anon;
grant execute on function public.add_store_item(text, int, text, text, text, text, numeric, text), public.remove_store_item(bigint) to authenticated;

-- layout fix from the owner: caps are left of the shoe wall; the old caps spot is the sports-clothes rack
delete from public.store_layout_slots where slot_id in ('FRONT-R-CAPS', 'BACK-L-2');
