-- 0037: explicit service_role grants on everything in public (issue #58).
--
-- Supabase no longer grants new public tables to anon, authenticated and service_role
-- automatically (changelog 45329; default for projects created after May 30, 2026, and for
-- every project from October 30, 2026). The Mumbai project is one of those. anon and
-- authenticated were already explicit (0017), but service_role only had 0008's
-- "grant all on all tables", which covers tables that existed then. On Mumbai that left
-- service_role without privileges on rate_limits (0016) and wallet_entries_id_seq (0036), so
-- the health probe's secret-key read got 42501 (HTTP 403) and the migrate workflow stopped.
--
-- service_role bypasses RLS and is used only by server code (lib/supabase/admin.ts), so it
-- gets every privilege, as 0008 intended and as the old platform default gave it. The default
-- privileges make tables and sequences that later migrations create get the same grant.
-- Additive and idempotent: on a project that already has these grants it changes nothing.

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

alter default privileges for role postgres in schema public grant all on tables to service_role;
alter default privileges for role postgres in schema public grant all on sequences to service_role;
