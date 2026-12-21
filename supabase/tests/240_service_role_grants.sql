-- service_role grants (issue #58, migration 0037). Supabase no longer grants new public
-- tables to service_role by itself, and the shim mirrors that, so these fail when a
-- migration adds a table, view or sequence that server code (secret key) cannot use.
begin;

select tests.assert(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
     and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
     and not has_table_privilege('service_role', c.oid, 'select, insert, update, delete')
), 'service_role can read and write every public table and view');

select tests.assert(not exists (
  select 1 from pg_sequences s
   where s.schemaname = 'public'
     and not has_sequence_privilege('service_role', format('%I.%I', s.schemaname, s.sequencename), 'usage, select')
), 'service_role can use every public sequence');

-- The table the health check reads with the secret key (the http_403 on Mumbai).
select tests.assert(has_table_privilege('service_role', 'public.rate_limits', 'select'), 'service_role reads rate_limits');

-- A table created later by postgres gets the grant through default privileges...
create table public.t240_new_table (id bigserial primary key);
select tests.assert(has_table_privilege('service_role', 'public.t240_new_table', 'select, insert, update, delete'),
                    'new tables are granted to service_role');
select tests.assert(has_sequence_privilege('service_role', 'public.t240_new_table_id_seq', 'usage'),
                    'new sequences are granted to service_role');
-- ...but not to the signed-in or anonymous API roles (still deny by default, 0017).
select tests.assert(not has_table_privilege('authenticated', 'public.t240_new_table', 'select')
                and not has_table_privilege('anon', 'public.t240_new_table', 'select'),
                    'new tables stay closed to anon and authenticated');

rollback;
