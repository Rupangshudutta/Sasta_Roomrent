-- After 0040 on existing data: listings keep working without a map link, and the new checks
-- are in place.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'properties' and column_name = 'map_url') then
    raise exception 'map_url column missing';
  end if;
  if not exists (select 1 from pg_constraint where conname = 'properties_map_url_google') then
    raise exception 'map_url check missing';
  end if;
end;
$$;
