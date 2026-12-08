-- 0022: remove the unused pg_net extension.
--
-- Why: it was enabled from the dashboard into the `public` schema (Security Advisor:
-- "Extension in Public") and is not part of any migration. Nothing uses it: no function
-- calls net.http_*, there are no Database Webhooks (no supabase_functions schema), and its
-- request queue was empty on 2026-11-20. pg_net cannot be moved with ALTER EXTENSION ...
-- SET SCHEMA, so if HTTP-from-Postgres is ever needed, enable it again from the dashboard,
-- which installs it into `extensions`.

drop extension if exists pg_net;
