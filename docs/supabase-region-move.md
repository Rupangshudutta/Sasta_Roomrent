# Runbook: move the Supabase project from Tokyo to Mumbai

Phase 4 of [db-latency-advisor-plan.md](./db-latency-advisor-plan.md). Supabase cannot change the
region of an existing project, so this creates a new project in **Mumbai (`ap-south-1`)**, copies the
schema, data and photos into it, and points the app at it.

**Why:** each database round trip from the Worker currently costs 0.3–0.45 s, almost all of it network
time to Tokyo (SQL itself takes under 10 ms). Most users are in India. The expected result is roughly
80–150 ms per round trip; verify it afterwards with `/api/health` → `database.latencyMs`.
**Why now:** with a 15 MB database and a handful of users, this move will never be cheaper.

**Who:** the account owner. It needs the Supabase dashboard, the database password, the secret keys and
the Cloudflare and GitHub settings; none of these should pass through an AI assistant.

**Time:** about one hour, including a write freeze of about 15 minutes. Users sign in again once after
the switch, because the new project has its own signing keys. Passwords keep working because the
password hashes are copied.

---

## 0. Before you start

- Merge and apply everything up to migration `0025` on the current project first (Database migrate
  workflow), so both projects run the same schema.
- Tools on your machine: Node 22, `npx supabase` (CLI 2.119.0 from `devDependencies`) and `psql` 16 or
  newer.
- Pick a quiet hour. Writes made to the old project after step 3 would not be copied.

Keep these in a password manager, not in files in the repo:

| Name           | Where to find it                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------------- |
| `OLD_DB_URL`   | Old project → Connect → Session pooler (port 5432), with the old database password                 |
| `NEW_DB_URL`   | New project → Connect → Session pooler (port 5432), with the new database password                 |
| New keys       | New project → Project Settings → API Keys: publishable `sb_publishable_…` and secret `sb_secret_…` |
| Old secret key | Old project → Project Settings → API Keys (only needed for the photo copy)                         |

## 1. Create the new project

1. Supabase → New project → same organisation. Name it e.g. `sasta-room-mumbai`, region **South Asia
   (Mumbai)**, and generate a strong database password (store it).
2. Authentication → URL Configuration: copy **Site URL** and **Redirect URLs** from the old project
   (`WORKER_URL`, `WORKER_URL/auth/**`, and localhost entries if you use them).
3. Authentication → Sign In / Providers → Email: same settings as the old project (confirm email, and
   turn on **leaked password protection** if your plan allows it). Copy the SMTP settings and email
   templates if you customised them.
4. Project Settings → JWT Keys: confirm the current key is an asymmetric **ECC (P-256)** key, like the old
   project's. `getClaims()` then verifies tokens locally.

## 2. Create the schema in the new project

From the repo root, on your machine:

```bash
npx supabase db push --db-url "$NEW_DB_URL"
```

This applies every migration in order and records them in the new project's migration history, so the
Database migrate workflow keeps working later. Do not run `seed.sql`: step 4 copies the live data,
reference data included.

## 3. Freeze writes, then dump the data

Writes happen only when someone registers, books, lists or is moderated. At this scale it is enough to
pick a quiet moment and not use the admin panel. Then dump the data, without the schema:

```bash
npx supabase db dump --db-url "$OLD_DB_URL" --data-only --use-copy \
  --schema public,auth -f data.sql
```

`data.sql` contains personal data (emails, phone numbers, password hashes). Keep it out of the repo and
delete it at the end.

## 4. Load the data into the new project

The migrations already inserted reference rows (cities, amenities, platform settings), and the dump
contains them too, so empty those tables first. Then load with triggers off, so the profile bootstrap
and guard triggers do not run again over the copied rows:

```bash
psql "$NEW_DB_URL" -v ON_ERROR_STOP=1 <<'SQL'
truncate public.audit_log, public.notifications, public.contact_messages, public.payment_events,
  public.payments, public.reviews, public.favorites, public.bookings, public.property_amenities,
  public.property_photos, public.properties, public.owner_profiles, public.profiles,
  public.localities, public.amenities, public.cities, public.platform_settings, public.rate_limits
  restart identity cascade;
SQL

psql "$NEW_DB_URL" --single-transaction -v ON_ERROR_STOP=1 \
  -c "set session_replication_role = replica" -f data.sql
```

If `psql` stops on a conflict in an `auth` table, the new project's `auth` schema has a newer version
than the old one. Re-run the load, after `truncate auth.users cascade`, with the problem table excluded
(`-x auth.<table>` in the dump command). Session, refresh-token and flow-state tables can be skipped
safely, because everyone signs in again anyway.

Check that the row counts match. Run this on both projects and compare:

```sql
select 'users' t, count(*) from auth.users union all
select 'profiles', count(*) from public.profiles union all
select 'properties', count(*) from public.properties union all
select 'photos', count(*) from public.property_photos union all
select 'bookings', count(*) from public.bookings union all
select 'reviews', count(*) from public.reviews union all
select 'cities', count(*) from public.cities union all
select 'notifications', count(*) from public.notifications;
```

## 5. Copy the listing photos

Storage files are not in the database dump. Copy them with the same paths:

```bash
OLD_SUPABASE_URL=https://<old-ref>.supabase.co OLD_SUPABASE_SECRET_KEY=<old sb_secret_…> \
NEW_SUPABASE_URL=https://<new-ref>.supabase.co NEW_SUPABASE_SECRET_KEY=<new sb_secret_…> \
node scripts/db/copy-storage.mjs --dry-run      # prints the object count
# same command without --dry-run copies them
```

Photo URLs are built from `NEXT_PUBLIC_SUPABASE_URL` at runtime (`lib/supabase/storage.ts`), so
nothing in the database needs rewriting. Check that no stored value points at the old host:

```sql
select count(*) from public.profiles where avatar_url like '%zwnfcvpqxdnvdqrdihed%';
```

## 6. Switch the app to the new project

**Cloudflare** (Workers & Pages → sasta-roomrent → Settings):

- Variables and Secrets (runtime): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
  `SUPABASE_SECRET_KEY` (type Secret).
- Build → Variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. They are
  inlined at build time, so the app must be **rebuilt**: Deployments → latest → Retry build, or push a
  commit.

**GitHub** (Settings → Secrets and variables → Actions):

- Variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
  `SUPABASE_PROJECT_REF` (new ref), `SUPABASE_DB_POOLER_HOST` (New project → Connect → Session pooler
  host, e.g. `aws-0-ap-south-1.pooler.supabase.com`).
- Environment `production-db` → secret `SUPABASE_DB_PASSWORD` (new password).

Then update the old defaults in a small PR: `.env.example`, `ci.yml` and `db-migrate.yml` fallbacks,
and the variable table in `LAUNCH.md`.

## 7. Verify

1. `https://sasta-roomrent.rupangshudutta.workers.dev/api/health`: `status: ok`,
   `privilegedDatabase.ok: true`, and `database.latencyMs` well below the old 300–440 ms. Run it a few
   times.
2. Sign in as a tenant, an owner and the admin. Browse, search, open a listing (photos load), save a
   favourite, and as the owner upload a photo to a draft. As the admin, approve a listing.
3. Run Actions → Database migrate once. It should report no pending migrations.
4. Check the Cloudflare response header `Cf-Placement` again (Smart Placement may now run the Worker
   closer to Mumbai).
5. Supabase Advisors on the new project: 0 errors. Expected warnings are the 9 audited admin RPCs, plus
   leaked password protection if your plan cannot turn it on.

## 8. Rollback and clean-up

- **Rollback** (only before new writes matter): put the old values back in Cloudflare and GitHub and
  rebuild. Anything written to the new project in the meantime stays there only.
- Delete `data.sql`.
- Keep the Tokyo project for a quiet week (Free plan projects pause after a week without activity,
  which is fine), then delete it from the dashboard.
