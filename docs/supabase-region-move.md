# Runbook: move the Supabase project from Tokyo to Mumbai

**Status: done on 2026-12-20.** The app, Database migrate and Production smoke point at the Mumbai
project `tvpumxjbruwoimjsnlas`. The Tokyo project `zwnfcvpqxdnvdqrdihed` is kept untouched as a
fallback until the owner deletes it (section 5). After the switch, the Mumbai project's missing
`service_role` grants (issue #58) were fixed by migration 0037. This page stays as the record of how the
move was done.

Phase 4 of [db-latency-advisor-plan.md](./db-latency-advisor-plan.md). Supabase cannot change the
region of an existing project, so this creates a new project in **Mumbai (`ap-south-1`)**, copies the
schema, data and photos into it, and points the app at it.

**Why:** each database round trip from the Worker currently costs 0.3–0.45 s, almost all of it network
time to Tokyo (SQL itself takes under 10 ms). Most users are in India. The expected result is roughly
80–150 ms per round trip; verify it afterwards with `/api/health` → `database.latencyMs`.
**Why now:** with a 15 MB database and a handful of users, this move will never be cheaper.

**How:** the manual workflow **Actions → Supabase region move** (`.github/workflows/region-move.yml`,
issue #48) does the backup, copy and checks with the repository's secrets, so no password or key passes
through a laptop or an AI assistant. It never writes to the old project. Its scripts are
`scripts/db/region-move.sh` (database) and `scripts/db/copy-storage.mjs` (Storage); CI tests the database
part on plain Postgres (`scripts/db/region-move-test.sh`).

**Time:** the copy takes a few minutes. Writes made to the old project after the last copy and before the
switch would stay there, so the switch is done at a quiet moment, right after a fresh copy. Users may
have to sign in once more, because the new project signs sessions with its own keys. Passwords keep
working because the password hashes and user ids are copied. `PAYOUT_DATA_KEY` must not change: the
bank details are encrypted by the app with it, and the copy keeps the encrypted text as it is.

---

## 0. What travels and what does not

| Copied by the workflow                                                              | Set by hand in the new project's dashboard                                   |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Schema, RLS, functions, triggers, buckets (from the migrations, `supabase db push`) | Authentication → URL Configuration: Site URL and Redirect URLs               |
| Every `public` row, with sequence values                                            | Sign In / Providers → Email: Confirm email, leaked password protection (Pro) |
| Every `auth` row: users (ids, password hashes, roles in metadata), identities       | SMTP settings, email rate limit, the Confirm signup template                 |
| Storage objects (same paths, so `property_photos.storage_path` stays valid)         | Enable IP address forwarding (issue #33)                                     |
| Migration history (so Database migrate keeps working)                               | JWT Keys: an asymmetric ECC (P-256) key, as on the old project               |

Scheduled jobs are Cloudflare cron triggers (`wrangler.jsonc`), not pg_cron, so nothing else moves.

## 1. Secrets and variables

GitHub → Settings → Environments → `production-db`:

| Name                          | Kind     | Value                                                                                       |
| ----------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| `SUPABASE_DB_PASSWORD`        | secret   | old project's database password (already there)                                             |
| `NEW_SUPABASE_DB_PASSWORD`    | secret   | new project's database password                                                             |
| `OLD_SUPABASE_SECRET_KEY`     | secret   | old project → Project Settings → API Keys, `sb_secret_…`                                    |
| `NEW_SUPABASE_SECRET_KEY`     | secret   | new project → Project Settings → API Keys, `sb_secret_…`                                    |
| `BACKUP_PASSPHRASE`           | secret   | a long random phrase, kept in a password manager; it decrypts the backup                    |
| `NEW_SUPABASE_DB_POOLER_HOST` | variable | optional: new project → Connect → Session pooler host (aws-0 and aws-1 are tried otherwise) |

The repository is public, so anyone can read the workflow's logs and download its artifacts. The backup
is therefore encrypted, and the scripts print table names and counts only.

## 2. Run the workflow

1. **check**: both projects connect; the summary shows Postgres versions, tables, users and migrations.
   The new project should show 0 public tables and 0 users.
2. **backup** (optional on its own; `copy` backs up first anyway): the artifact
   `supabase-backup-<old-ref>-<run>` holds `full.dump` (schema and data of `public`, `auth`, `storage` and
   the migration history, `pg_restore` format), `data.sql`, every Storage object with `manifest.json`
   (path, type, size, SHA-256) and the logs. Download and decrypt it with
   `gpg --decrypt supabase-backup.tar.gz.gpg | tar -xz`. Artifacts are kept 90 days, so keep a copy.
3. **copy**, with `confirm` = the new project's ref: backup, then `supabase db push` on the new project,
   then every `public` and `auth` row in one transaction with triggers off (so the profile bootstrap and
   guard triggers do not run again over copied rows), then the Storage objects, then **verify**.
   It refuses when the new project already has data. With `replace_new_data` it replaces an earlier copy,
   but still refuses when the new project has an account or a newer row that the old one lacks.
4. **verify**: per table row count and checksum (over the columns both projects have), sequence values,
   migration history, and every Storage object by SHA-256. Any difference fails the run.

## 3. Switch the app to the new project

Do it right after a fresh **copy** with `replace_new_data` at a quiet moment, and once the dashboard
settings of step 0 are in place on the new project.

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
- Environment `production-db`: first add `OLD_SUPABASE_DB_PASSWORD` (the old password, so the region
  move workflow can still compare the two), then set `SUPABASE_DB_PASSWORD` to the new password.

Then update the old defaults in a small PR: `.env.example`, `ci.yml` and `db-migrate.yml` fallbacks,
and the variable table in `LAUNCH.md`.

## 4. Verify after the switch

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

## 5. Rollback and clean-up

- **Rollback** (only before new writes matter): put the old values back in Cloudflare and GitHub and
  rebuild. Anything written to the new project in the meantime stays there only.
- Run **verify** right after the switch, before new sign-ups or bookings arrive: a difference means a
  write reached the old project between the last copy and the switch.
- Keep the Tokyo project for a quiet week (Free plan projects pause after a week without activity,
  which is fine), then delete it from the dashboard.
