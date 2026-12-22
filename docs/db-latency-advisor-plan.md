# Database latency & Supabase Advisor remediation plan

**Update (2026-12-22): done.** PR #16 is merged and migrations 0021–0025 are live; Phase 4 (the move
to Mumbai) was completed on 2026-12-20. The live project is now `tvpumxjbruwoimjsnlas` and the
remaining Advisor items are tracked in issue #56. The rest of this page is the plan as written.

Status (2026-12-08): Phases 0–3 are implemented on branch `fix/db-advisor-phase1` (PR #16), with
migrations `0021`–`0025`, SQL tests `110`–`130` and unit tests. **Nothing is applied to production
until the PR is merged and the Database migrate workflow runs.** Phase 4 (move to Mumbai) is a
runbook for the account owner: [supabase-region-move.md](./supabase-region-move.md).

| Phase                           | State                            | Where                                                                                                            |
| ------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 0 Instrument                    | done (opt-in)                    | `lib/supabase/timed-fetch.ts`, Worker variable `SUPABASE_TIMING_LOG=true`                                        |
| 1a Advisor errors, reviews bug  | done                             | `0021`, `0022`                                                                                                   |
| 1b Service-role-only RPCs       | done, **needs the secret first** | `0023`, `lib/supabase/service-rpc.ts`; db-migrate refuses to run while `/api/health` lacks `SUPABASE_SECRET_KEY` |
| 2 RLS consolidation, helpers    | done                             | `0024`, `supabase/tests/120_rls_consolidation.sql`                                                               |
| 3.1 Cross-request cache (D1)    | done (in-memory)                 | `lib/cache/shared-cache.ts`                                                                                      |
| 3.2 Waterfalls (D4)             | done                             | `0025` search in one call, listing page in one wave + streamed owner sections, dashboard bell streamed           |
| 3.4 Edge-cacheable public pages | not started (deliberate)         | needs the header's session state moved to a client island; see Phase 3 below                                     |
| 4 Region move                   | runbook ready                    | [supabase-region-move.md](./supabase-region-move.md), `scripts/db/copy-storage.mjs`                              |

Project: `zwnfcvpqxdnvdqrdihed` (production). All diagnostics were read-only.

---

## 1. What was measured

| Fact                                       | Value                                                                                                                               | Source                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Region / plan / compute                    | Tokyo `ap-northeast-1`, Free plan, **Nano** (shared CPU)                                                                            | Dashboard → Settings → Infrastructure       |
| Postgres                                   | 17.6, `max_connections` 60, `shared_buffers` 224 MB                                                                                 | `version()`, `current_setting()`            |
| Database size                              | **15 MB**, ~30 live rows in total; cache hit ratio **99.96 %**                                                                      | `pg_database_size`, `pg_statio_user_tables` |
| JWT signing key                            | ECC P-256 (asymmetric) → `getClaims()` verifies locally, no Auth round trip                                                         | Dashboard → JWT Keys                        |
| Worker placement                           | `Cf-Placement: local-SIN` (Smart Placement is **not** moving the Worker toward Tokyo)                                               | response headers                            |
| One trivial query, Worker → Supabase       | **298–441 ms**                                                                                                                      | `/api/health` `database.latencyMs` (5 runs) |
| Same query inside Postgres                 | **0.42 ms** mean                                                                                                                    | `pg_stat_statements`                        |
| Live TTFB from an Indian connection (warm) | `/` 1.77–1.83 s · `/properties` 1.90–2.05 s · `/locations` 1.30–1.38 s · `/about` 0.46–0.75 s · `/favicon.ico` (static) 0.34–0.51 s | `curl -w`                                   |
| Network RTT from the same connection       | Mumbai ~80 ms · Singapore ~110–200 ms · Tokyo ~180–200 ms                                                                           | TCP connect to AWS regional endpoints       |

**Conclusion.** SQL execution is not the bottleneck: Postgres answers in well under 10 ms. Over 99 %
of every query's latency is the network path Worker (Singapore) → Supabase gateway (Tokyo), and each page
pays it once per _sequential_ query wave. The levers, in order of impact: put the database near the
users, stop making round trips that should be cached, and remove sequential waves. Index and RLS
tuning matters for future scale and for the Advisor, but at today's size it will not change TTFB noticeably.

---

## 2. Advisor findings and what to do with each

Security Advisor: **2 errors, 22 warnings, 1 info**. Performance Advisor: **0 errors, 18 warnings, 19 info**.

### 2.1 Errors (critical)

| #   | Finding               | Object                         | Cause                                               | Fix (phase)                                                                                                                                                                                                                                                                                                                        |
| --- | --------------------- | ------------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | Security Definer View | `public.booking_party_names`   | migration 0014, `security_invoker = off` on purpose | **Done in 0021.** The privileged view moved to the new **non-exposed `private` schema** (its `WHERE auth.uid() …` clause is still the access control); `public.booking_party_names` is now a `security_invoker` view over it with the same columns. App code unchanged. Splinter only checks exposed schemas, so the error clears. |
| E2  | Security Definer View | `public.owner_public_profiles` | migration 0009, `security_invoker = off`            | **Done in 0021**, same pattern. Views rather than `SECURITY DEFINER` functions, because the planner inlines views and pushes `where id = $1` down to the primary key, while a definer function would return every owner first.                                                                                                     |

### 2.2 Security warnings

| #   | Finding                                          | Object(s)                                                                                                                                                                    | Fix (phase)                                                                                                                                                                                                                                                                                                                                                                    |
| --- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| W1  | Extension in Public                              | `pg_net`                                                                                                                                                                     | Nothing uses it: no function calls `net.http_*`, no `supabase_functions` schema, request queue empty, and it is not in any migration (dashboard drift). `drop extension pg_net;` If webhooks are needed later, re-enable it from the dashboard into `extensions`. **Needs your confirmation (production change).** (P1)                                                        |
| W2  | Leaked Password Protection Disabled              | Auth                                                                                                                                                                         | Dashboard → Authentication → Sign In / Providers → Email → "Prevent use of leaked passwords". Supabase may only offer this on the Pro plan; if the toggle is locked, record it as accepted for now. (P1, dashboard)                                                                                                                                                            |
| W3  | Public Bucket Allows Listing                     | `storage.property-photos`                                                                                                                                                    | Policy `property-photos: public read` lets anyone _list_ every object path, including draft photos (paths contain owner ids). Public URLs do not need a SELECT policy. Replace it with an owner-scoped SELECT (`(storage.foldername(name))[1] = auth.uid()::text`), which Storage still needs for owners to delete/replace their own files. (P1)                               |
| W4  | Public/Signed-in can execute SECURITY DEFINER fn | `rls_auto_enable()` (×2)                                                                                                                                                     | Supabase's auto-RLS event-trigger function. Event triggers do not need EXECUTE: `revoke execute … from public, anon, authenticated`. (P1)                                                                                                                                                                                                                                      |
| W5  | Public/Signed-in can execute SECURITY DEFINER fn | `consume_rate_limit()` (×2)                                                                                                                                                  | Anyone can call it over `/rest/v1/rpc`: write junk rows, or pre-burn a victim's key (it is `scope:sha256(ip)`). Revoke from `anon, authenticated`; call it from `lib/security/rate-limit.ts` through the service-role client. **Phase 1b**: the production Worker has no `SUPABASE_SECRET_KEY` yet (`/api/health`), so doing this now would silently switch rate limiting off. |
| W6  | Public/Signed-in can execute SECURITY DEFINER fn | `is_admin()`, `current_user_role()` (×4)                                                                                                                                     | Used inside RLS policies and invoker triggers, so callers need EXECUTE, but they need not be RPC endpoints. Move them to the `private` schema (granted `usage` + `execute` to `anon, authenticated`, not exposed by PostgREST) and repoint policies/triggers. Done together with the policy rewrite. (P2)                                                                      |
| W7  | Public/Signed-in can execute SECURITY DEFINER fn | `increment_property_view()` (×2)                                                                                                                                             | Intended public counter. Either accept, or call it through the service-role client from the server action and revoke from the API roles. Recommended: revoke + service role. **Phase 1b**, for the same reason as W5 (view counting would stop).                                                                                                                               |
| W8  | Signed-in can execute SECURITY DEFINER fn        | `approve_listing, reject_listing, set_listing_featured, set_user_active, set_user_role, set_review_visibility, mark_contact_message, get_booking_contacts, request_city` (9) | **By design**: these are the audited RPCs; each checks `is_admin()` / party membership inside. Accept and document.                                                                                                                                                                                                                                                            |
| I1  | RLS Enabled No Policy (info)                     | `public.rate_limits`                                                                                                                                                         | Intentional (only the definer function touches it). Add an explicit `restrictive … using (false)` policy for API roles so intent is visible and the lint clears. (P1)                                                                                                                                                                                                          |

### 2.3 Performance warnings: 18 × Multiple Permissive Policies

Permissive policies for the same role and action are OR'd and each is evaluated, so merging them is
semantics-preserving. The pattern behind most of them: an `admin write` / `owner write` policy declared
`FOR ALL`, which silently also applies to SELECT.

| Table                                   | Overlap today                                                         | Target                                                                                                     |
| --------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `amenities`, `cities`, `localities` (3) | `public read` + `admin write FOR ALL` on SELECT                       | Split admin write into `INSERT` / `UPDATE` / `DELETE` policies                                             |
| `bookings`                              | 3 SELECT (tenant / owner / admin)                                     | One SELECT: `tenant_id = uid or owner_id = uid or private.is_admin()`                                      |
| `owner_profiles` (2)                    | SELECT (own + admin), UPDATE (own + admin)                            | One policy per action with OR'd condition                                                                  |
| `payments`                              | 3 SELECT (payer / payee / admin)                                      | One SELECT                                                                                                 |
| `profiles` (2)                          | SELECT, UPDATE                                                        | One per action                                                                                             |
| `properties` (2)                        | 3 SELECT, 2 UPDATE                                                    | SELECT `to anon`: `status = 'approved'`; SELECT `to authenticated`: approved or owner or admin; one UPDATE |
| `property_amenities`                    | `read with listing` + `owner write FOR ALL`                           | Owner write split into INSERT/DELETE                                                                       |
| `property_photos` (4)                   | `owner write FOR ALL` + `admin write FOR ALL` overlap on every action | One policy per action                                                                                      |
| `reviews` (2)                           | 3 SELECT, 2 UPDATE                                                    | One per action                                                                                             |

Also in this rewrite: the photo/amenity read policies run an `EXISTS` on `properties`, which itself runs
the properties RLS again (nested RLS per child row). Replace with a `STABLE SECURITY DEFINER`
`private.can_read_property(uuid)` that encodes the same rule (approved, or owner, or admin) once.

### 2.4 Performance info

**6 unindexed foreign keys** → plain btree indexes added in 0021 (all tables are tiny, cost is
negligible; they matter for `ON DELETE` checks and owner/admin lookups):
`audit_log(actor_id)`, `contact_messages(handled_by)`, `payments(payee_id, created_at desc)`,
`properties(approved_by)`, `property_amenities(amenity_id)`, `reviews(booking_id)`. The linter counts a
partial index whose leading column is the key as covering it, so `properties(city_id)` and
`reviews(property_id)` are not reported. Expect the six new indexes to show up as "Unused Index" (info)
until real traffic uses them; with ~30 rows the planner prefers sequential scans.

**13 unused indexes** → mostly _not_ defects: with ~30 rows the planner prefers sequential scans, and
payments are feature-flagged off. Keep the GIN search indexes, booking/payment/favorites indexes and
everything enforcing uniqueness. Drop only the two that are genuinely useless (P1):

- `localities_city_idx`: duplicate of the leading column of `unique (city_id, slug)`.
- `profiles_email_idx`: a btree cannot serve the admin search's `email ilike '%q%'`. Replace with a
  `gin_trgm_ops` index only if admin user search becomes slow.

**Re-check on 2026-12-19 (issue #40, migration 0032):** the advisor reported 17 unused indexes, 9
signed-in-callable SECURITY DEFINER RPCs (W8 above, still by design) and leaked password protection
off (Pro plan only). Dropped `property_photos_phash_idx`: no query filters on `phash` alone; the
per-listing duplicate check uses `property_photos_property_phash_idx` and the cross-listing check is a
hamming-distance pass a btree cannot serve (checked with 50,000 synthetic rows). The other 16 stay
(foreign keys, search, date-ordered lists, demo cleanup). `supabase/tests/200_advisor_rpc_guards.sql`
checks that every W8 RPC refuses a signed-in tenant and owner, and that the kept indexes still exist.
Re-check unused indexes about a month after launch, once stats reflect real traffic.

---

## 3. Defects found beyond the Advisor

| #      | Defect                                                                                                                                                                                                                                                                                                                                                                                                                        | Evidence                                                                                                                                                                 | Impact                                                                    |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| **D1** | **`unstable_cache` does nothing in production.** `open-next.config.ts` sets no `incrementalCache`, and OpenNext's default is `"dummy"`, whose `get`/`set` throw "does not cache anything". Cities, amenities, platform settings, city/locality stats, featured listings and the listing count hit Tokyo on every request, although the code comments promise 60–300 s caching (true on Netlify, lost in the Cloudflare port). | `node_modules/@opennextjs/aws/dist/overrides/incrementalCache/dummy.js`; `pg_stat_statements`: `platform_settings` 562 calls, `cities` 333, `locality_listing_stats` 312 | ~0.3–0.45 s query wave on almost every public page                        |
| **D2** | **`public_reviews` drifted from its migration and hides every review.** Live view has `security_invoker=true`; migration 0013 creates it with `off`. Under invoker rights the inner join to `profiles` is filtered by profiles RLS (own row / admin only), so visitors and other users get **zero rows**. Unnoticed only because `reviews` is empty.                                                                          | `pg_class.reloptions`                                                                                                                                                    | Reviews never show on listings once real reviews exist; repo ≠ production |
| D3     | Every listing view rewrites `properties.updated_at` (the `set_updated_at` trigger fires on the `views_count` update), so the sitemap's `lastModified` changes on every page view, and each view is a 45–55 ms write through the lifecycle trigger.                                                                                                                                                                            | `increment_property_view` mean 44–55 ms; `app/sitemap.ts` uses `updated_at`                                                                                              | Wrong SEO signal, needless write cost                                     |
| D4     | Sequential waves in hot paths: listing detail (signed in) = listing → profile → favorites = **3 waves**; search = RPC → hydrate = **2 waves**; every dashboard page = `requireRole` → unread count; every protected form action = rate-limit RPC → action.                                                                                                                                                                    | code: `app/(public)/properties/[id]/page.tsx`, `features/search/queries.ts`, `components/layout/dashboard-shell.tsx`, `lib/security/rate-limit.ts`                       | +0.3–0.45 s per extra wave                                                |
| D5     | Production has objects that are not in migrations: `pg_net`, `rls_auto_enable` + `ensure_rls` event trigger (Supabase-managed), the `public_reviews` change.                                                                                                                                                                                                                                                                  | catalog queries                                                                                                                                                          | Migration replays (new project, CI shim) do not reproduce prod            |

Accepted for now (not defects): Nano compute is ample for 15 MB; `pg_timezone_names` (686 ms mean) is
PostgREST's schema-cache load after restarts/DDL, not a request path.

---

## 4. Plan

Each phase is independently shippable. Migrations continue the `2026100112002x_*.sql` sequence, run
through `npm run db:test` (SQL assertion suite in `supabase/tests/`) and `npm run check`, then the
manual `db-migrate` workflow.

### Phase 0 — Instrument (½ day)

- Pass a timing `fetch` to the three Supabase clients (`lib/supabase/{server,public,admin}.ts`) and emit
  `Server-Timing` + a `db.call` log line (table/rpc name, ms). Gives per-page attribution in Workers
  Observability and a before/after baseline. Remove or sample once the work is done.

Implemented as an opt-in: set the plain Worker variable `SUPABASE_TIMING_LOG=true` to get one
`{"event":"db.call","target":"rest:cities","status":200,"ms":312}` line per call (paths only, never
query strings); remove the variable to switch it off. No `Server-Timing` header: Server Components
cannot set response headers once streaming has started.

### Phase 1a — Advisor errors, security warnings, the reviews bug (implemented, not applied)

`0021_advisor_security_fixes.sql`:

1. `private` schema (no `create` for anyone, `usage` for the API roles, not exposed by PostgREST).
2. E1, E2 and D2: the three views' privileged reads live in `private` views; the public views are
   `security_invoker` wrappers with unchanged names and columns. This also restores `public_reviews`
   for visitors (reproduced locally: with production's current setting a visitor reads the review row
   but gets 0 rows from the view).
3. W3 owner-scoped storage SELECT, W4 `rls_auto_enable` revoke (only if it exists), I1 explicit deny policy.
4. D3: `properties_set_updated_at` now calls `properties_touch_updated_at()`, which ignores
   `views_count`, `rating_*`, `updated_at`, `search_tsv` (a trigger `WHEN` clause cannot do this on a
   table with generated columns).
5. The 6 FK indexes; `localities_city_idx` and `profiles_email_idx` dropped.

`0022_drop_unused_pg_net.sql`: W1, kept in its own file so it can be left out.

W2 is a dashboard toggle (Authentication → Sign In / Providers → Email).

Verified locally on Postgres 16 with the CI shim: the whole suite passes, and the new tests fail
against the pre-0021 schema. Splinter run locally, before → after: errors 3 → 0; bucket listing,
unindexed FKs and "RLS enabled, no policy" cleared. Expected in production after applying:
**0 errors**; security warnings 22 → 18 (17 once W2 is on); performance info: unindexed FKs 6 → 0,
while unused indexes go 13 → 11 plus the 6 new ones until they are used.

### Phase 1b — needs `SUPABASE_SECRET_KEY` on the Worker first (implemented)

W5 and W7: call `consume_rate_limit` and `increment_property_view` through the service-role client,
then revoke `EXECUTE` from `anon, authenticated` (security warnings −4). Order: add the secret
(Cloudflare → Settings → Variables and Secrets, type Secret), deploy the code, then apply the migration.

Implemented as `0023_service_role_only_rpcs.sql` plus `createServiceRpcClient()`
(`lib/supabase/service-rpc.ts`), used by `checkRateLimit` and `recordListingViewAction`. Without the key
it falls back to the request's client, which works only until 0023 is applied, and logs
`supabase.service_role_missing` once. A 42501 from the rate limiter is then logged as an error. The
Database migrate workflow checks the live `/api/health` for `privilegedDatabase.ok` before pushing
(`skip_app_check` input to override when the site is down on purpose).

### Phase 2 — RLS consolidation (1 migration, ~1 day) (implemented)

- Rewrite the 18 overlapping policy sets per the table in 2.3; move `is_admin` / `current_user_role` to
  `private` and repoint policies + invoker triggers (W6); add `private.can_read_property()`.
- Tests: the existing suites (`010_profiles` … `090_privileges`) must pass unchanged; that is the
  proof the rewrite preserved access. Expected: 0 performance warnings, security warnings −4.

Implemented as `0024_rls_consolidation.sql`:

- One permissive policy per table, role and action; `FOR ALL` write policies split per action. Anon
  gets its own read policies (`status = 'approved'`, `is_visible`), signed-in users one OR'd policy.
- `private.is_admin()` / `private.current_user_role()` hold the SECURITY DEFINER logic and every policy
  calls them. The `public` functions remain as SECURITY INVOKER wrappers, so the trigger functions and
  RPCs of 0002–0020 are untouched instead of being rewritten in one risky migration. The wrappers are
  still callable over `/rpc` but only tell callers their own role, and the lint no longer applies.
- `private.can_read_property()` was **not** added: a SECURITY DEFINER function cannot be inlined, so it
  would run once per photo/amenity row, while the `EXISTS` sub-select is planned as a semi-join. At
  today's size neither is measurable; the `EXISTS` keeps one place for the rule.
- Proof: suites 010–110 pass unchanged; `120_rls_consolidation.sql` checks owner, admin and visitor
  paths of every merged policy, and asserts the Advisor rules (it fails on the pre-0024 schema).
  Locally: overlapping permissive policies 18 → 0; SECURITY DEFINER functions executable by anon
  4 → 0 (with 0023) and by signed-in users 13 → 9 (the audited RPCs, W8).

**Expected Advisors in production after 0021–0025:** 0 errors; security warnings 22 → 10 (9 by-design
RPCs + leaked-password protection, which is a dashboard toggle); performance warnings 18 → 0.

### Phase 3 — Fewer round trips in the app (~2–3 days)

1. **D1, real cross-request cache.** Configure OpenNext's documented stack for this size: R2 incremental
   cache wrapped in the regional (Cache API) cache, D1 tag cache so `revalidateTag(PUBLIC_DATA_TAG)` works
   after admin edits, memory queue. Adds an R2 bucket + D1 database binding in `wrangler.jsonc` (both
   free-tier). Check the 3 MiB gzip limit with `npx wrangler deploy --dry-run`. _Fallback with no new
   infrastructure:_ a per-isolate in-memory TTL memo for the reference queries (admin edits then appear
   within the TTL instead of instantly).
2. **D4 waterfalls.** Listing detail: start `getCurrentUser()` / `getFavoriteIds()` in the same
   `Promise.all` as `getPublicListing()`. Search: make the SQL function return `setof public.properties`
   so one `rpc(…).select(listingCardSelect, { count: "exact" })` call returns ordered cards + total.
   Dashboard shell: render the unread badge inside `<Suspense>` so the shell does not wait for it.
3. Rate limiting keeps its Postgres counter (windows are 10 min–24 h; Cloudflare's rate-limit binding
   only supports 10 s / 60 s periods), so that round trip stays on login/register/contact/booking
   submits. It gets cheap with Phase 4.
4. Later: make public pages edge-cacheable. They are dynamic only because `SiteHeader` reads the
   session cookie; moving the signed-in state to a small client island lets `/`, `/locations`, `/about`
   and listing pages be cached (`"use cache"` / ISR) and served at static-asset speed.

What was implemented (2026-12-08):

1. **Cache (D1):** `lib/cache/shared-cache.ts` replaces `unstable_cache` for the catalog queries,
   featured listings and the listing count. R2 is not enabled on the Cloudflare account and the Cache
   API is a no-op on `*.workers.dev`, so the store is the Worker isolate's memory: fresh for the TTL
   (300 s reference data, 120 s stats, 60 s featured/count), then served stale for one more TTL while a
   single background refresh runs (`after()` → `waitUntil`), concurrent misses share one query, errors
   are never cached. Admin moderation and owner listing edits call `invalidateSharedCache(PUBLIC_DATA_TAG)`;
   that clears the isolate handling the edit at once, and other isolates converge within the TTL (at
   most 2×TTL). Upgrade path: R2 incremental cache plus a custom domain.
2. **Waterfalls (D4):** search is one call (`search_listing_cards`, 0025, returns `{total, items}` in
   `search_properties` order). Until 0025 is applied, PostgREST answers `PGRST202` and search falls back
   to the old two-step path (logged as `search.cards_rpc_missing`), so the Worker can deploy before the
   migration; remove that guard once every environment has 0025. The listing page loads listing, reviews, favourites and the user in one
   wave; favourites need only the verified user id (`getAuthUserId`), not the profile; the owner card and
   "More from this owner" stream in through `Suspense`. The dashboard frame no longer waits for the
   unread-notifications count.
3. Rate limiting stays in Postgres, as planned.
4. Edge-cacheable public pages: not started on purpose. It changes how the header and listing pages
   show signed-in state, and the gain is largest after the region move. Next candidate after Phase 4.

### Phase 4 — Move the database next to the users (biggest single win, ~1 day + 30 min window)

Step-by-step runbook: [supabase-region-move.md](./supabase-region-move.md) (schema via migrations,
data via `supabase db dump --data-only`, photos via `scripts/db/copy-storage.mjs`, then the
Cloudflare/GitHub switch). It needs the account owner's credentials, so it is not automated.

- Create a new project in **Mumbai `ap-south-1`** (Free plan allows two), apply migrations, restore data
  incl. `auth` users (Supabase's project-to-project migration guide), copy Storage objects, re-create the
  SMTP/Auth URL settings, then switch `NEXT_PUBLIC_SUPABASE_URL` / keys / `SUPABASE_PROJECT_REF` /
  pooler host in Cloudflare (build + runtime) and GitHub. Users re-login once (new signing keys).
- Why now: 15 MB and a handful of users is the cheapest this migration will ever be.
- Expected (estimate, verify with `/api/health` `latencyMs`): per query 300–440 ms → roughly 80–150 ms;
  combined with Phase 3, `/` and `/properties` from ~1.8–2.0 s toward ~0.6–0.8 s TTFB.
- Afterwards, re-check `Cf-Placement`; delete the Tokyo project only after a quiet week (needs your OK).

### Suggested order

P1 (clears the critical errors and the reviews bug) → P3.1 (cache) → P4 (region) → P3.2–3.4 → P2.

---

## 5. Housekeeping from this investigation

- A SQL Editor snippet named "Untitled query" (read-only diagnostics) was created in the dashboard under
  Private; delete it if you do not want it. Its Chrome tab is still open with unsaved edits.
