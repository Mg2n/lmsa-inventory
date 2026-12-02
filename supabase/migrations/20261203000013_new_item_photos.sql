-- =====================================================================
-- New items must have a photo (owner's rule, 2026-12-03). Photos live in a
-- PRIVATE storage bucket; staff can upload and view them through signed
-- URLs. add_new_item() refuses an item without an uploaded photo.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('new-item-photos', 'new-item-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy new_item_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'new-item-photos' and (select private.is_staff()));
create policy new_item_photos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'new-item-photos' and (select private.is_staff()));

-- (new_items is empty, so the column can be required straight away)
alter table public.new_items add column photo_path text not null default '';
alter table public.new_items alter column photo_path drop default;

drop function if exists public.add_new_item(text, text, text, text, numeric, text);
create or replace function public.add_new_item(p_name text, p_photo_path text, p_type text default null, p_color text default null,
                                               p_size text default null, p_qty numeric default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare v_id bigint;
begin
  if not private.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  if coalesce(btrim(p_photo_path), '') = '' or not exists (
       select 1 from storage.objects where bucket_id = 'new-item-photos' and name = p_photo_path) then
    raise exception 'صورة الصنف مطلوبة' using errcode = '22023';
  end if;
  insert into public.new_items (name, item_type, color, size, qty, note, photo_path, created_by)
  values (btrim(p_name), nullif(btrim(p_type), ''), nullif(btrim(p_color), ''), nullif(btrim(p_size), ''),
          p_qty, nullif(btrim(p_note), ''), p_photo_path, auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.add_new_item(text, text, text, text, text, numeric, text) from public, anon;
grant execute on function public.add_new_item(text, text, text, text, text, numeric, text) to authenticated;
