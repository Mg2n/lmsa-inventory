-- Apply together with the app version that creates shelves with
-- on_conflict = (whsno, code); the older version still needs unique (code).
alter table public.locations drop constraint locations_code_key;
