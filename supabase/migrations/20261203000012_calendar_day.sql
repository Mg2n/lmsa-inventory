-- Owner asked to go back to the normal calendar day (00:00 -> 24:00), 2026-12-03.
-- The helpers stay, so a different start hour is a one-line change later.
create or replace function private.business_day_start()
returns interval language sql immutable set search_path = ''
as $$ select interval '0 hours' $$;
