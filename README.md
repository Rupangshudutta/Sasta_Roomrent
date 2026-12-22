# Sasta Room — Long-Term Room Rental Marketplace

Broker-free PGs, hostels, shared rooms, single rooms and flats for long-term stays in India, for
students and working professionals. Owners list rooms, the admin approves them, room seekers send
booking requests, owners accept, and both sides connect directly. Listing Partners bring owners onto
the platform and earn a fixed reward for each one.

Live site: `https://sasta-roomrent.rupangshudutta.workers.dev` (a custom domain comes later, see
[`LAUNCH.md`](./LAUNCH.md) §2 step 8). Operator steps for launch are in [`LAUNCH.md`](./LAUNCH.md);
engineering rules for contributors are in [`CLAUDE.md`](./CLAUDE.md).

## Stack

| Layer              | Tech                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------- |
| Frontend + backend | Next.js 16 (App Router, typed routes), React 19, TypeScript 5 (strict), Tailwind CSS 4      |
| Server logic       | Server Actions and Route Handlers; every input validated with zod 4                         |
| Database           | Supabase PostgreSQL, Mumbai region (`ap-south-1`); authorization in RLS, triggers and RPCs  |
| Auth               | Supabase Auth (email + password, email confirmation, password reset) via `@supabase/ssr`    |
| Storage            | Supabase Storage (listing photos, compressed and perceptually hashed in the browser)        |
| Payments           | Paysharp UPI (primary), Cashfree and Zoho Payments (backups), all UPI only, feature-flagged |
| Email              | Resend (best-effort; a failed email never fails a request)                                  |
| Hosting            | Cloudflare Workers via `@opennextjs/cloudflare`: Workers Builds, Smart Placement, Cron      |
| Tests              | Vitest (unit), SQL tests on Postgres (`supabase/tests`), Playwright + axe (end-to-end)      |
| Repository / CI    | GitHub + GitHub Actions (CI, Database migrate, Production smoke, Supabase region move)      |

Node 22 (`.nvmrc`). Exact versions are in `package.json`.

## Repository layout

```text
app/                       Routes only; pages stay thin and call features/
├── (public)/              Home, /properties (search), /properties/[id] (listing),
│                          /properties/[id]/request, /locations, /about, /contact, /safety,
│                          /privacy, /terms
├── (auth)/                /login, /register (tabs: room seeker, owner, partner),
│                          /forgot-password, /reset-password
├── (account)/             /change-password, /notifications (any signed-in role)
├── (tenant)/dashboard/    Room seeker: requests, saved rooms, payments, wallet, refer & earn, profile
├── (owner)/owner/         Owner: listings (new, edit, photos), booking requests, payouts, wallet,
│                          refer & earn, profile
├── (partner)/partner/     Listing Partner: overview, owner leads, wallet, profile
├── (admin)/admin/         Admin: overview, listings review, users, contact inbox, payments,
│                          owner payouts, commission, partners, referrals, wallets
├── api/health/            Health and configuration report (names missing variables, never values)
├── api/payments/webhook/[gateway]/   Paysharp, Cashfree and Zoho webhooks
├── auth/callback/, auth/confirm/     Email-link and code exchange for Supabase Auth
├── account-deleted/, account-suspended/
└── icon.svg, favicon.ico, apple-icon.png, robots.ts, sitemap.ts, error.tsx, not-found.tsx
features/<domain>/         actions.ts (Server Actions) · queries.ts · schema.ts (zod) · components/
                           admin, auth, bookings, catalog, contact, favorites, listings,
                           notifications, payments, payouts, profile, referrals, reviews, search, wallet
components/                brand/ (logo), layout/ (shells, header, footer, nav), listings/, ui/
lib/
├── supabase/              client.ts, server.ts, public.ts, admin.ts (service role, server-only),
│                          proxy.ts (session refresh, route guard), auth-ip-forwarding.ts,
│                          service-rpc.ts, timed-fetch.ts
├── payments/              registry.ts, reconcile.ts, signatures.ts, gateways/{paysharp,cashfree,zoho}.ts
├── payouts/crypto.ts      AES-256-GCM for owners' bank account numbers
├── security/              Postgres-backed rate limits (rate-limit.rules.ts lists every limit)
├── auth/                  session, requireRole, current-password re-check
├── config/                env parsing, health report, security headers, site and dashboard nav
├── maintenance/           Cron jobs: keep-alive, rate-limit purge, pending sign-ups, wallet holds
└── email/, images/, cache/, logging/, forms/, actions/, utils/
supabase/
├── migrations/            0001–0038, forward-only, applied by the Database migrate workflow
├── tests/                 SQL tests run in CI (RLS, RPC guards, wallet concurrency, …)
├── rollbacks/             Prepared down migrations, only where a change is risky
├── seed.sql               Reference data (cities, amenities, platform settings); idempotent
└── demo/                  The 56 sample listings and how to remove them
scripts/                   ci/ (bundle scan), cf/ (Workers Builds), db/ (tests, promote admin, region move)
tests/e2e/                 Playwright specs
docs/                      Runbooks and plans; prototype/ is the original HTML (reference only, never served)
types/database.types.ts    Generated from the schema (`npm run db:types`; CI fails if it is stale)
worker.ts                  Worker entry: OpenNext's fetch handler + scheduled() for the Cron Triggers
proxy.ts                   Next.js 16 proxy (formerly middleware): refreshes the Supabase session
wrangler.jsonc, open-next.config.ts, next.config.ts
```

## Brand assets

The Sasta Room mark (a house with a rupee inside, brand red `#EE2E24`) is our own; nothing from the
Next.js/Vercel starter is shipped.

| File                             | Used for                                                   |
| -------------------------------- | ---------------------------------------------------------- |
| `app/icon.svg`                   | Source drawing; browser tab icon (Next.js file convention) |
| `app/favicon.ico`                | 16/32/48 px fallback icon, generated from `app/icon.svg`   |
| `app/apple-icon.png`             | 180 px iOS home-screen icon, generated from `app/icon.svg` |
| `components/brand/logo-mark.tsx` | Inline logo in the header, dashboard bar and footer        |

If you change the drawing, update `app/icon.svg` and `logo-mark.tsx` together, then regenerate the
`.ico` and `.png` from the SVG (e.g. with `sharp`, which is already installed). Design tokens (colours,
radii, fonts) live in the `@theme` block of `app/globals.css`.

## Roles

| Role (code name) | Who                     | How the account is made        | Notes                                                                    |
| ---------------- | ----------------------- | ------------------------------ | ------------------------------------------------------------------------ |
| `tenant`         | Room seeker             | "Room seeker" tab on /register | "Tenant" in code and the database always means the person seeking a room |
| `owner`          | Room or PG owner        | "Owner" tab                    | Lists rooms, answers requests, receives the booking token by payout      |
| `partner`        | Listing Partner (agent) | "Partner" tab                  | Needs admin approval before adding owner leads; no ID documents asked    |
| `admin`          | Sasta Room team         | Never through sign-up          | Promoted with `scripts/db/promote-admin.sh` (LAUNCH.md §2 step 3)        |

Every role lands on `/` after sign-in (a `?next=` link still wins). `proxy.ts` sends signed-out
visitors away from `/dashboard`, `/owner`, `/partner`, `/admin`, `/notifications` and
`/change-password`; `requireRole()` re-checks the role on every dashboard page.

## Core flows

```text
Listing   Owner → listing form (draft) → photos → submit (pending) → Admin approves or rejects
          → approved listings appear in search and the sitemap
Booking   Room seeker → search (city, type, rent, amenities, gender, sort) → listing → request
          → Owner accepts or rejects → on accept both sides see each other's contact details
          → pending → accepted / rejected / cancelled → active → completed
          → review once the stay is active or completed
Token     Only when payments are switched on: room seeker pays the booking token for an ACCEPTED
          booking → gateway checkout → status confirmed with the gateway's own API → Supabase
          → Sasta Room pays the token out to the owner by hand (see "How money moves")
Referral  Every account has a code (SR-XXXXXX) and a share link → a new owner signs up with it
          (code only at sign-up, one referrer per owner, no self-referral) → their first listing
          is approved → a reward (default ₹50) is created → Admin approves it → it lands in the
          referrer's wallet. Partners can also file owner leads; a lead is matched by phone number.
Wallet    Approved rewards are wallet credit. Room seekers can spend up to the cap (default ₹100)
          on a booking token, the rest is always paid by UPI, and the wallet part comes back on
          cancel, reject or refund. Owners withdraw ₹50–₹100 at a time; partners withdraw their
          whole balance from ₹500. Room seekers never cash out. Admin pays withdrawals by hand.
Account   Profile edit, change password, delete account (both re-check the current password),
          notifications bell, email confirmation with resend, password reset by email link
```

The reward amount and the wallet limits are admin settings (Admin → Referrals, Admin → Wallets).

### How money moves

- **Booking token**: `platform_settings.booking_token_amount` (default ₹499; there is no admin screen for
  it yet, so change it in SQL). The room seeker pays it **into Sasta Room's gateway account**, only after
  the owner accepts, from the booking page (`/dashboard/bookings/[id]`). On a phone Paysharp opens a UPI
  app; on a computer it shows a QR code. Cashfree uses its SDK and Zoho its widget.
- **Owner payout**: owners save one UPI ID or one bank account at `/owner/payouts`; the bank number is
  encrypted with `PAYOUT_DATA_KEY` before it reaches Postgres. **Admin → Owner payouts**
  (`/admin/payouts`, migration 0039) lists every paid token: **To send** once the owner marks the tenant
  as moved in, **On hold** before that, **Needs a decision** if the booking closed after paying, and
  **Sent**. The admin sends the money by hand from the business bank or UPI app, then records the UTR
  with **Mark as sent**. Postgres checks the token is paid and due, fills the owner, amount and
  destination itself, refuses a second record and notifies the owner, who sees each token on
  `/owner/payouts`. The owner is owed the token less Sasta Room's commission. The app never sends money
  by itself. A full bank number is revealed on demand, and each reveal is audited.
- **Commission**: Sasta Room keeps a percentage of each token and the owner gets the rest. **Admin →
  Commission** sets the default (`platform_settings.commission_rate`, 10%) and an own rate for any owner
  (`owner_commission_rates`). The rate is fixed per token when the tenant pays it
  (`booking_token_commissions`), so a later change never alters tokens already paid. It is taken on the
  whole token, wallet part included, because Sasta Room covers the wallet part.
- **Refunds** are issued in the gateway's dashboard; the webhook and status check then mark the payment
  `refunded` here.
- **Rent and deposit** are not collected online; the payment `purpose` enum keeps `security_deposit` and
  `rent` for later.

### Switching online payments on

An admin switches payments on and off in **Admin → Payments** (`platform_settings.payments_enabled`,
migration 0039; the old `PAYMENTS_ENABLED` variable is no longer read). `paymentsAvailable()` in
`lib/payments/registry.ts` shows the pay button only when all three hold:

1. the switch is on,
2. `SUPABASE_SECRET_KEY` works (payment rows are written with the service role),
3. the chosen gateway has every key (Paysharp: `PAYSHARP_API_BASE_URL`, `PAYSHARP_API_TOKEN`,
   `PAYSHARP_WEBHOOK_TOKEN`; Cashfree and Zoho: see `.env.example`), set as Cloudflare Worker secrets.

The switch refuses to turn on while the chosen gateway is missing a key, and names the missing ones. It
is read fresh on every page, not from the per-isolate settings cache, so a change shows at once.
Switching off stops new orders, while open ones are still confirmed. A gateway without keys shows "Keys
missing" and cannot be picked. `/api/health` names any missing key and reports the switch under
`flags`. Full steps: [`LAUNCH.md`](./LAUNCH.md) §2 step 4.

## Main modules

| Module                          | What it does                                                                                                                                         |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/auth`                 | Sign-up with role, sign-in, email confirmation and resend, password reset, one account per phone and email                                           |
| `features/listings`             | Owner listing form (Google Maps link or current location), bills and house rules, photo manager (compression, duplicate-photo check)                 |
| `features/search`               | Search page, filters, sort, gallery, view counter (`search_listing_cards()`, one round trip)                                                         |
| `features/bookings`             | Booking requests, owner decision, booking detail with contact sharing                                                                                |
| `features/favorites`, `reviews` | Saved rooms; reviews of an active or completed stay                                                                                                  |
| `features/payments`             | Booking-token orders, status checks, admin payments switch and gateway choice (`lib/payments/` talks to gateways)                                    |
| `features/payouts`              | Owner payout details (UPI checked through Paysharp; bank encrypted) and booking-token payouts (Mark as sent)                                         |
| `features/referrals`            | Codes, share card, partner leads, partner approval, reward review, reward amount                                                                     |
| `features/wallet`               | Balance and ledger, withdrawals, admin adjust and freeze, wallet settings                                                                            |
| `features/admin`                | Overview counts, listing review (with matching photos from other listings), users (suspend, role)                                                    |
| `features/notifications`        | In-app notifications (bell), written by database triggers                                                                                            |
| `features/contact`, `profile`   | Contact form to the admin inbox; profile, change password, delete account                                                                            |
| `worker.ts`, `lib/maintenance`  | Cron at 00:00 UTC: keep-alive and rate-limit purge. Cron at minute 30 hourly: remove sign-ups unconfirmed for 24 h+ and give back stale wallet holds |

## Security

- **Authorization lives in Postgres**: RLS on every table, column-level grants, triggers for business
  rules (no booking on a sample listing, one open token order per booking, append-only wallet ledger)
  and RPCs. Server Actions re-check the role; the UI never decides access.
- **SECURITY DEFINER RPCs**: 17 on the live project, all on purpose. Each checks its caller inside
  Postgres (`is_admin()` or the row's owner); `supabase/tests/120_rls_consolidation.sql` and
  `200_advisor_rpc_guards.sql` pin the list. Everything else is SECURITY INVOKER, so RLS still applies.
- **Grants**: the Mumbai project does not grant new tables to the API roles by itself (Supabase changed
  this for projects created after May 30, 2026). Migration 0037 gives `service_role` default privileges;
  every new table must grant `anon` and `authenticated` explicitly.
- **Secrets**: the service-role key is used only in `lib/supabase/admin.ts` (`server-only`) and, for Auth
  calls only, in `lib/supabase/auth-ip-forwarding.ts`. Only `NEXT_PUBLIC_*` reaches the browser, and CI
  scans the client bundle for secret values. Secrets are Cloudflare Worker secrets, never
  `wrangler.jsonc` vars.
- **Rate limits**: Postgres fixed windows keyed by hashed IP, email or user id, on sign-up, sign-in,
  password reset, confirmation resend, contact, booking requests, payment orders and status checks,
  payout details, password change, account deletion, phone change, partner leads and wallet withdrawals
  (`lib/security/rate-limit.rules.ts`).
- **Supabase Auth per visitor**: each visitor's IP goes in `Sb-Forwarded-For`, so Supabase's Auth limits
  apply per person rather than to the whole Worker (needs the dashboard switch in LAUNCH.md §2 step 1).
- **Payments**: a status changes only after the gateway's own API confirms it (webhooks and the browser
  only trigger a check). Cashfree and Zoho webhook signatures are verified in constant time; Paysharp's
  webhook URL carries a secret token instead. Webhooks are idempotent per gateway event id.
- **Payout data**: bank account numbers are AES-256-GCM encrypted with `PAYOUT_DATA_KEY`, the ciphertext
  column is never granted to API roles, and each admin reveal is audited.
- **Headers**: HSTS preload, CSP (self + Cashfree SDK + Zoho widget), `frame-ancestors 'none'`, nosniff,
  from `lib/config/security-headers.ts` and `public/_headers` (a unit test keeps them identical).
- **Scale rule**: Supabase returns at most 1,000 rows per request, so never count or sum by loading rows
  in JavaScript. Use a `count: "exact", head: true` query or a Postgres aggregate (migration 0035).

## Local development

```bash
nvm use                      # Node 22
npm install
cp .env.example .env.local   # then fill in the values you need
npm run dev                  # next dev (Turbopack) on http://localhost:3000
npm run preview              # OpenNext build, served in the local Workers runtime (workerd)
```

- `.env.local` needs at least `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL` and
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Server features (payments, payouts, email, rate limits, view
  counter) turn on as their keys are added, and `/api/health` lists what is missing. `npm run preview`
  also reads `.dev.vars` (gitignored); put `NEXTJS_ENV=development` there.
- Use a non-production Supabase project or a local Postgres for development. Never put the production
  secret key on a laptop.

| Command                                      | What it does                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| `npm run check`                              | Typecheck, lint, format check and unit tests (run before every commit) |
| `npm run test`                               | Vitest unit tests                                                      |
| `npm run db:test`                            | Applies every migration to a local Postgres and runs `supabase/tests`  |
| `bash scripts/db/upgrade-test.sh`            | Applies the newest migration over existing rows, as production would   |
| `npm run db:types`                           | Regenerates `types/database.types.ts` after a schema change            |
| `npm run build:next` then `npm run test:e2e` | Playwright against `next start` (or `PLAYWRIGHT_BASE_URL=<deploy>`)    |

`db:test` expects Postgres on `localhost:5432` with user and password `postgres`; CI uses a service
container.

## Deployment

```text
PR → CI (quality, database, build + e2e) → squash-merge into Rupangshu-Dev
   → Cloudflare Workers Builds: npm run build, npx wrangler deploy
   → Worker sasta-roomrent (Next.js via OpenNext) → Supabase (Mumbai) → Paysharp / Cashfree / Zoho
```

- **Every merge into `Rupangshu-Dev` deploys the live site today.** `main` is kept as the future
  production branch; read LAUNCH.md §3 before switching.
- **A merge never applies migrations.** Run Actions → **Database migrate** (manual, environment
  `production-db`, secret `SUPABASE_DB_PASSWORD`) on the PR branch first, then merge. The workflow refuses
  to run while the live `/api/health` says the service-role key does not work.
- **Production smoke** (manual, and every 6 hours) checks health, the secret-key database check, search,
  the sitemap and security headers.
- `npm run build` is the OpenNext build into `.open-next/`; `npm run build:next` is the plain
  `next build --webpack` it calls. Config: `wrangler.jsonc` (bindings, Smart Placement, Cron Triggers),
  `open-next.config.ts`, `worker.ts`. The gzipped Worker must stay under 3 MiB, and CI checks it.

Variables, dashboard settings, rollback and day-one signals are in [`LAUNCH.md`](./LAUNCH.md).

## Product direction

The MVP is the core loop: **search → listing → booking request → owner approval → direct connection**,
with the booking token, Listing Partners, referrals and the wallet built around it.

The launch is planned for the end of December 2026, for 1 lakh+ users. What is still open before then is
listed in [`LAUNCH.md`](./LAUNCH.md) §0: Paysharp keys and a real sandbox payment, the Supabase dashboard
email settings, the Supabase plan decision (issue #22), and confirming the owner payout rules (issue #61).

After the core flow is stable: maps, chat, automated owner verification, recommendations,
subscriptions, online rent and deposit collection, and automatic payouts.

Development and MVP infrastructure stay on free tiers until usage requires upgrades.
