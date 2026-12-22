# Sasta Room — launch guide

Everything an operator needs to take `Rupangshu-Dev` to production and run day one.
Secrets are never written here or in chat: they go straight into GitHub and Cloudflare.
For what the app does and how the code is laid out, see [`README.md`](./README.md).

## 0. Still to do before launch (end of December 2026)

State on 2026-12-22. Tick these off here as they are done.

- [ ] **Supabase Auth settings on the Mumbai project** (section 2, step 1): custom SMTP, email rate
      limit, "Confirm signup" template, "Confirm email" on, IP address forwarding. The region move made a
      new project, so check each one there even if it was set on Tokyo.
- [ ] **Payments** (section 2, step 4): add the Paysharp keys, `PAYSHARP_WEBHOOK_TOKEN` and
      `PAYOUT_DATA_KEY` as Worker secrets, set `PAYMENTS_ENABLED=true`, redeploy, pick Paysharp in
      Admin → Payments. Until then tenants see no pay button and the owner payout form offers UPI only.
- [ ] **A real Paysharp sandbox payment** end to end (order, UPI app or QR, webhook, `paid` in Admin →
      Payments, a refund). Ask Paysharp whether webhooks are signed; today the URL token is the only check.
- [ ] **Owner payouts are recorded nowhere.** The admin pays owners by hand from Admin → Payout details;
      decide how to track which tokens were paid out before real money arrives.
- [ ] **Signed-in flows on the live site**: the partner, wallet and account-settings flows have been
      tested end to end locally only. Sign in as each role on the live site once.
- [ ] **Supabase plan** for 1 lakh+ users (issue #22) and the Mumbai Advisor review (issue #56).
- [ ] **Tokyo project** (`zwnfcvpqxdnvdqrdihed`): kept as a fallback since the 2026-12-20 switch. Delete
      it from the dashboard after a quiet week, and then the GitHub secret `OLD_SUPABASE_DB_PASSWORD`.
- [ ] **Custom domain** when ready (section 2, step 8).
- [ ] Known scale limits to revisit after launch: some per-user lists are not paged, and the sitemap
      stops at 5,000 listings (`app/sitemap.ts`).

## 1. Environment matrix

Production runs on the Cloudflare Worker `sasta-roomrent` (Workers Builds, connected to this GitHub
repo); Netlify, the previous host, is retired (section 2, step 9).
`WORKER_URL` below means `https://sasta-roomrent.rupangshudutta.workers.dev` (Workers & Pages →
sasta-roomrent → Settings → Domains & Routes), or the custom domain once attached.

Cloudflare has **two** places for variables, and `NEXT_PUBLIC_*` must be in both:

- **Build variables** (Settings → Builds → Variables and secrets): read by `next build` and _inlined_
  into the bundle. Only `NEXT_PUBLIC_*` matter here. The Builds section has two tabs, **Production**
  and **Previews Base** (PR branches, `npx wrangler preview`): set them in both (Previews Base →
  Import copies them from Production). Done for the three Supabase/site values on 2026-11-19.
  Each pushed branch gets its own Preview (environment selector next to "Production") with its **own
  copy** of the build variables, taken from Previews Base when that Preview is first created. Changing
  Previews Base later does not update existing Previews: edit them under that Preview → Settings →
  Builds → Variables and secrets. The dashboard can keep showing "Unsaved changes" after a
  successful Save; reload to check.
- **Runtime secrets** (Settings → Variables and Secrets → Add → type **Secret**): read via
  `process.env` while serving and by the Cron Trigger. `/api/health` and `worker.ts` read
  `NEXT_PUBLIC_SUPABASE_*` at runtime too, so add them here as well. Use type Secret for everything
  (never `vars` in `wrangler.jsonc`); `keep_vars: true` also preserves plain-text ones across deploys.
  The dashboard only accepts them once code is deployed. Set on 2026-11-19 for Production: the three
  `NEXT_PUBLIC_SITE_URL` / `NEXT_PUBLIC_SUPABASE_*` values (health `ok`). The server secrets below are
  still to add. Netlify never had them either (both hosts reported `privilegedDatabase` and `email` as
  missing in `/api/health`), so adding them turns those features on rather than restoring them.

| Variable                                                                       | CF build | CF runtime secret | GitHub Actions                     | Purpose                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------ | -------- | ----------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`                                                         | ✅       | ✅                | ✅ variable                        | Absolute URLs in emails, sitemap, auth redirects (`WORKER_URL` / custom domain)                                                                                                                                                                                     |
| `NEXT_PUBLIC_SUPABASE_URL`                                                     | ✅       | ✅                | ✅ variable                        | Supabase project URL                                                                                                                                                                                                                                                |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`                                         | ✅       | ✅                | ✅ variable                        | Anon key; safe in the browser, RLS applies                                                                                                                                                                                                                          |
| `SUPABASE_SECRET_KEY`                                                          | —        | ✅                | —                                  | Service role, in `lib/supabase/admin.ts` (webhook, payments, emails, and since migration 0023 the rate limiter and view counter: add it **before** running Database migrate) and on Auth calls only in `lib/supabase/auth-ip-forwarding.ts` (must be `sb_secret_…`) |
| `PAYMENTS_ENABLED`                                                             | —        | ✅ `false`        | —                                  | Master switch for the booking-token flow (until KYC)                                                                                                                                                                                                                |
| `SUPABASE_TIMING_LOG`                                                          | —        | optional `true`   | —                                  | Diagnostics: one `db.call` log line per Supabase query with its duration (default off)                                                                                                                                                                              |
| `PAYSHARP_API_BASE_URL`, `PAYSHARP_API_TOKEN`                                  | —        | ✅                | —                                  | Paysharp UPI orders, status checks, UPI ID checks for owner payouts (base URL from Paysharp; sandbox and live differ)                                                                                                                                               |
| `PAYSHARP_WEBHOOK_TOKEN`                                                       | —        | ✅                | —                                  | Random 24+ characters; goes in the Paysharp webhook URL because Paysharp does not sign webhooks                                                                                                                                                                     |
| `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`                                 | —        | ✅                | —                                  | Cashfree orders and status; the secret also verifies Cashfree webhooks                                                                                                                                                                                              |
| `CASHFREE_ENVIRONMENT`                                                         | —        | ✅ `sandbox`      | —                                  | `sandbox` or `production`                                                                                                                                                                                                                                           |
| `ZOHO_PAYMENTS_ACCOUNT_ID`, `ZOHO_PAYMENTS_API_KEY`                            | —        | ✅                | —                                  | Zoho Payments account and widget API key                                                                                                                                                                                                                            |
| `ZOHO_OAUTH_CLIENT_ID`, `ZOHO_OAUTH_CLIENT_SECRET`, `ZOHO_OAUTH_REFRESH_TOKEN` | —        | ✅                | —                                  | Zoho API access (refresh token from a one-time consent at api-console.zoho.in)                                                                                                                                                                                      |
| `ZOHO_WEBHOOK_SIGNING_KEY`                                                     | —        | ✅                | —                                  | Verifies Zoho webhooks (Settings → Webhooks → View signing key)                                                                                                                                                                                                     |
| `ZOHO_PAYMENTS_TEST_MODE`                                                      | —        | ✅ `true`         | —                                  | Zoho widget sandbox mode                                                                                                                                                                                                                                            |
| `PAYOUT_DATA_KEY`                                                              | —        | ✅                | —                                  | 32 random bytes, base64 (`openssl rand -base64 32`); encrypts owners' bank account numbers. Never rotate without re-encrypting                                                                                                                                      |
| `RESEND_API_KEY`, `EMAIL_FROM`                                                 | —        | ✅                | —                                  | Transactional email (best-effort; app works without)                                                                                                                                                                                                                |
| `NOTIFY_EMAIL`                                                                 | —        | ✅                | —                                  | Where contact-form enquiries go (falls back to `platform_settings.support_email`)                                                                                                                                                                                   |
| `SUPABASE_DB_PASSWORD`                                                         | —        | —                 | ✅ secret                          | `supabase db push --db-url` in `db-migrate.yml` (via the session pooler)                                                                                                                                                                                            |
| `SUPABASE_DB_POOLER_HOST`                                                      | —        | —                 | optional variable                  | Session pooler host; defaults to `aws-0-ap-south-1.pooler.supabase.com`                                                                                                                                                                                             |
| `SUPABASE_PROJECT_REF`                                                         | —        | —                 | ✅ variable `tvpumxjbruwoimjsnlas` | Target project                                                                                                                                                                                                                                                      |
| `SITE_URL`                                                                     | —        | —                 | ✅ variable `WORKER_URL`           | Smoke-test target for scheduled runs (set 2026-11-19)                                                                                                                                                                                                               |

`/api/health` lists which capability is missing which variable by **name**, never value.

## 2. One-time setup checklist

1. **Supabase Auth → URL configuration**: Site URL = `WORKER_URL` (switched from the Netlify URL on
   2026-11-19; use the custom domain once one is attached). Redirect URLs: `WORKER_URL/auth/**`. The app
   sends sign-up links to `NEXT_PUBLIC_SITE_URL/auth/confirm` and reset links to
   `…/auth/confirm?next=/reset-password`. Supabase accepts any redirect on the Site URL's host and
   matches other hosts against the allow list using the full URL, query string included, so the
   `/auth/**` entry keeps the Worker URL working if the Site URL later moves to a custom domain. Add
   `https://<custom-domain>/auth/**` once a domain is attached. PR previews inline the production
   `NEXT_PUBLIC_SITE_URL`, so their auth links land on production and need no entry.
   **Email confirmation is on (issue #24, 2026-12-18; it was off from 2026-10-24).** Do these in
   this order, because Supabase rolls a sign-up back when its confirmation email cannot be sent
   (log event `auth.register confirmation_email_failed`), and the built-in sender only delivers to
   members of the project's team, a few per hour:
   1. **Custom SMTP**: Authentication → Emails → SMTP Settings (e.g. Resend: host `smtp.resend.com`,
      port 465, user `resend`, password = API key, sender on your verified domain with SPF and DKIM).
      Password reset needs this too.
   2. **Rate limit**: Authentication → Rate Limits → "Rate limit for sending emails": raise it from
      the default to what launch traffic needs (every sign-up and resend is one email). The app adds
      its own limits on top (`register`, `resendConfirmation*` in `lib/security/rate-limit.rules.ts`).
   3. **Template**: Authentication → Emails → Templates → "Confirm signup": link to
      `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` (recovery:
      `type=recovery&next=/reset-password`). The default link only finishes signing in when the
      email is opened in the browser that signed up; phones often open mail in another app's
      browser. `/auth/confirm` accepts both formats, so this is safe to change at any time.
   4. **Switch**: Authentication → Sign In / Providers → Email → turn on "Confirm email". Leave
      "Email OTP Expiration" at 3600 s (anything under 24 hours works). A sign-up whose last link
      went out more than 24 hours ago and was never confirmed is removed by the Worker's hourly cron
      (`release_expired_pending_signups()`, migration 0030, issue #36; log event
      `auth.pending_released`), so a mistyped email holds a mobile number for about a day at most.
      Sign-up itself never removes an account. Accounts created while confirmation was off are
      already confirmed and are never touched.
   5. **IP address forwarding**: Authentication → Rate Limits → Enable IP address forwarding.
      Supabase Auth limits sign-up, password reset, email links, sign-in and session refresh per IP, and
      all of those calls come from our Worker, so without forwarding the whole site shares one budget
      (about 30 sign-ups and 150 sign-ins or refreshes per 5 minutes; issue #33). The app sends each
      visitor's IP in `Sb-Forwarded-For` (`lib/supabase/auth-ip-forwarding.ts`); Supabase only reads it
      with this switch on and only when `SUPABASE_SECRET_KEY` is a new-format `sb_secret_…` key.
2. **Migrations**: add the `SUPABASE_DB_PASSWORD` secret above, then run the `db-migrate` workflow
   (Actions → Database migrate → Run workflow). It applies `supabase/migrations/*` and the seed.
   The workflow is manual only: merging a migration does not apply it. Run the workflow (or apply
   the file by hand and record it in `supabase_migrations.schema_migrations`) before merging code
   that needs it: since every merge into `Rupangshu-Dev` deploys, the order is **migrate on the PR
   branch first, then merge**.
   Rules for a new migration: grant every new table explicitly to `anon` / `authenticated` as needed
   (the Mumbai project no longer does it by itself; `service_role` is covered by migration 0037's
   default privileges); make it safe over existing rows (CI runs `scripts/db/upgrade-test.sh`); and never
   edit a file that has already been applied.
3. **Admin account**: register normally with the admin's email, then run
   `scripts/db/promote-admin.sh <email>` against the production database (needs the DB password locally).
   Sign-up can never choose the admin role.
4. **Payments** (when ready). Each gateway is optional; the admin can only pick one whose keys are set.
   - **Paysharp** (primary, UPI only): get the sandbox base URL and API token from Paysharp, add
     `PAYSHARP_API_BASE_URL`, `PAYSHARP_API_TOKEN` and a random `PAYSHARP_WEBHOOK_TOKEN`, and set the
     payment and refund webhook URL in the Paysharp dashboard to
     `WORKER_URL/api/payments/webhook/paysharp?token=<PAYSHARP_WEBHOOK_TOKEN>`. Sandbox UPI IDs that
     validate: `pstest2@yesb`, `pstest4@yesb`, `pstest6@yesb` … `pstest9@yesb`.
   - **Cashfree** (backup): add `CASHFREE_CLIENT_ID` / `CASHFREE_CLIENT_SECRET` (sandbox App ID and Secret
     key) and `CASHFREE_ENVIRONMENT=sandbox`. Orders send their own `notify_url`
     (`/api/payments/webhook/cashfree`); also add that URL in Developers → Webhooks for refund events.
   - **Zoho Payments** (backup): create a self client at api-console.zoho.in with scopes
     `ZohoPay.payments.CREATE,ZohoPay.payments.READ,ZohoPay.refunds.READ` (sandbox: `ZohoPaySandbox.*`),
     exchange the code for a refresh token, add the `ZOHO_*` secrets, and add a webhook to
     `WORKER_URL/api/payments/webhook/zoho` for `payment.succeeded`, `payment.failed`, `refund.succeeded`.
   - Add `PAYOUT_DATA_KEY` before owners can save bank accounts (migration 0031 is already live). Set
     `PAYMENTS_ENABLED=true`, redeploy, pick the gateway in Admin → Payments, and test with each gateway's
     sandbox before switching to live keys after KYC.
   - There is **no on/off switch in the admin pages**: the pay button appears only when
     `PAYMENTS_ENABLED=true`, `SUPABASE_SECRET_KEY` works and at least one gateway has all its keys
     (`paymentsAvailable()` in `lib/payments/registry.ts`). Admin → Payments shows "Online payments are
     switched off" until then, and a gateway without keys cannot be picked.
   - Money flow: the tenant pays the booking token (`platform_settings.booking_token_amount`, default
     ₹499, change it in SQL) into Sasta Room's gateway account after the owner accepts. The admin pays the
     owner by hand to the UPI ID or bank account in Admin → Payout details; the app records neither the
     payout nor which tokens were paid out.
5. **Email**: verify your sending domain in Resend, set `EMAIL_FROM="Sasta Room <no-reply@yourdomain>"`.
   Until then emails are skipped and logged as `email.skipped`.
6. **Region / latency**: the Supabase project runs in Mumbai (`ap-south-1`, `tvpumxjbruwoimjsnlas`; moved
   from Tokyo `zwnfcvpqxdnvdqrdihed` in Dec 2026, issue #48). `wrangler.jsonc` turns on
   Smart Placement, so Cloudflare runs the worker near the database when that is faster than running it
   near the visitor. Check Workers → sasta-roomrent → Metrics → Placement after a day of traffic.
   Measured 2026-11-20: Placement stays `local-SIN` and each query costs 0.3–0.45 s of network time, so
   the project moved to Mumbai: [docs/supabase-region-move.md](docs/supabase-region-move.md).
7. **Cloudflare Worker** (`sasta-roomrent`, Workers Builds connected to this repo):
   - Settings → Builds → **Production** (branch `Rupangshu-Dev`, later `main`, section 3): build command
     **`npm run build`** (required), deploy command `npx wrangler deploy`, root `/` (set 2026-11-19).
     In an OpenNext project `wrangler deploy` hands over to `opennextjs-cloudflare deploy`, which only
     deploys an existing `.open-next/` build and exits with "did you run the build command?" otherwise.
     With an empty build command Wrangler can't build first, and on a branch without `wrangler.jsonc`
     Wrangler auto-configures the project with a self-binding named after `package.json` (`sasta-room`),
     which fails with error 10143.
   - **Previews Base** (PR branches): deploy command `npx wrangler preview` (Workers Previews beta). It
     does not hand over to OpenNext, so the build command may stay empty: Wrangler runs `build.command`
     from `wrangler.jsonc` (`scripts/cf/workers-ci-build.mjs`), which runs `npm run build` inside Workers
     Builds when nothing has built yet, and skips when a dashboard build command already did.
   - Add the build variables and runtime secrets from section 1, then retry the latest build.
   - Config lives in the repo: `wrangler.jsonc` (bindings `ASSETS`, `IMAGES` for `next/image`,
     `WORKER_SELF_REFERENCE`; Smart Placement; observability), `open-next.config.ts` and `worker.ts`.
   - Security headers (HSTS, CSP, frame-ancestors, …) come from `lib/config/security-headers.ts` through
     `next.config.ts`, and from `public/_headers` for static files. Values are unchanged from the former
     `netlify.toml`.
   - **Keep-alive**: the Cron Trigger `0 0 * * *` in `wrangler.jsonc` calls `scheduled()` in `worker.ts`,
     which reads Supabase daily so the free-tier project is not paused (formerly a Netlify scheduled
     function). Check Settings → Triggers, and look for
     `keepalive.ok` in the logs. Delete it after moving Supabase to a paid plan.
   - **Images**: `/_next/image` uses the Cloudflare Images binding (free: 5,000 unique transformations a
     month). If that quota becomes a problem, set `images.unoptimized: true` in `next.config.ts` and
     remove the `images` binding.
   - **Plan limit**: the gzipped Worker must stay under 3 MiB on the Free plan (2.2 MiB on 2026-11-19).
   - **Server Actions skew**: no skew protection is switched on (Netlify had `NETLIFY_NEXT_SKEW_PROTECTION`).
     OpenNext has _experimental_ skew protection that routes old tabs to the worker version that rendered
     them: `cloudflare.skewProtection.enabled` in `open-next.config.ts`, `deploymentId: getDeploymentId()`
     in `next.config.ts`, `assets.run_worker_first: true`, preview URLs on, and secrets `CF_WORKER_NAME`,
     `CF_PREVIEW_DOMAIN`, `CF_ACCOUNT_ID`, `CF_WORKERS_SCRIPTS_API_TOKEN` (Workers Scripts:Read). It
     makes every static-asset request a billed Worker request, so it is off for now. Without it, a tab
     opened before a deploy gets `Failed to find Server Action` on its next submit and must reload.
8. **DNS / custom domain** (when ready): Workers & Pages → sasta-roomrent → Settings → Domains & Routes →
   Add → Custom domain. The zone must be on this Cloudflare account; Cloudflare creates the DNS record and
   certificate. Then update `NEXT_PUBLIC_SITE_URL` (build and runtime), the Supabase Auth URLs (step 1),
   the payment webhooks (step 4) and the GitHub variable `SITE_URL`. No cache-bypass rules
   are needed: the worker is the origin and dynamic routes send `private, no-store`.
9. **Netlify (previous host)**: retired on 2026-11-19. `netlify.toml` and `netlify/` are gone, the
   Supabase Site URL points at the Worker (step 1) and scheduled smoke runs target `SITE_URL`. The Netlify
   project `sastaroomrent` was deleted the same day, so `sastaroomrent.netlify.app` now returns 404. Its
   five variables were public values or flags that already existed on the Worker, and it had no forms.

### Current state of the live system (2026-12-22)

- **Database**: Supabase project `tvpumxjbruwoimjsnlas` in Mumbai, session pooler
  `aws-0-ap-south-1.pooler.supabase.com`. Migrations 0001–0038 applied; Database migrate targets it.
  The old Tokyo project `zwnfcvpqxdnvdqrdihed` is untouched and kept as a fallback (section 0).
- **Worker**: `sasta-roomrent`, deployed from `Rupangshu-Dev` by Workers Builds. Production smoke runs
  every 6 hours from the default branch (`Rupangshu-Dev`).
- **Payments**: off when last checked (no Paysharp keys or `PAYOUT_DATA_KEY` on the Worker), so there is
  no pay button and the payout form offers UPI only. `/api/health` shows the current state.
- **Sample data**: 56 sample listings with photos, see `supabase/demo/README.md`; remove them before or
  soon after launch with `scripts/db/remove-demo-data.sql`.
- **Admin accounts**: promoted with `scripts/db/promote-admin.sh`. Keep at least one admin on a mailbox
  that receives mail, so password reset works.

History worth knowing:

- 2026-10-22 → 23: the free-tier project paused for inactivity and every sign-in failed until it was
  restored by hand. The daily keep-alive Cron Trigger (step 7) prevents this now.
- 2026-10-24 → 12-18: email confirmation was off; it is on again since issue #24. Accounts created while
  it was off are confirmed and are never touched by the hourly clean-up.
- 2026-12-20: moved from Tokyo to Mumbai (issue #48, [docs/supabase-region-move.md](docs/supabase-region-move.md)).
- 2026-12-21: the Mumbai project did not grant tables to `service_role`, so the secret key got 403
  (issue #58); fixed by migration 0037, and Production smoke now fails when that check fails.

## 3. Release procedure

**Today the production branch is `Rupangshu-Dev`**, so every merge into it deploys the live site:

1. Work on a branch, open a PR into `Rupangshu-Dev`, wait for CI (quality, database, build + e2e).
2. If the PR adds a migration: run Actions → Database migrate on the PR branch first.
3. Squash-merge. Workers Builds builds and deploys (Workers & Pages → sasta-roomrent → Deployments).
4. Run Actions → Production smoke (it also runs every 6 hours). It checks `/api/health` (including the
   secret-key database check), anonymous search, sitemap, robots and security headers. A failing health
   check returns 503 and names the capability.

Later, to release from `main` instead, change the Production branch in Workers Builds (step 7) and
release with:

```
# on Rupangshu-Dev with CI green
git fetch origin && git checkout main && git merge --ff-only origin/Rupangshu-Dev && git push origin main
```

## 4. Rollback

- **Application**: Workers & Pages → sasta-roomrent → Deployments → previous version → "Rollback"
  (or `npx wrangler rollback`). Instant.
- **Database**: migrations are forward-only. Write a new migration that reverses the change; never edit an
  applied file. Data-destructive migrations must ship with the reversing migration prepared in the same PR.
- **Payments**: set `PAYMENTS_ENABLED=false` and redeploy. Existing `created` orders simply expire at the gateway. To move off a failing gateway without
  stopping payments, switch it in Admin → Payments instead; open orders keep reconciling on their own gateway.

## 5. Day-one playbook

| Signal                                                                                       | Where                                                   | Action                                                                                                                                    |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `status: degraded` from `/api/health`                                                        | smoke workflow / uptime monitor                         | Check the named capability's Worker secret, redeploy                                                                                      |
| `rate_limit.exceeded` log spikes                                                             | Worker logs (Observability; JSON lines, filter `event`) | Normal under attack; raise limits in `lib/security/rate-limit.ts` only if real users are hit                                              |
| `payments.webhook invalid_signature`                                                         | Worker logs                                             | Secret mismatch between the gateway and the Worker (Paysharp: the `token` in the webhook URL)                                             |
| `payments.duplicate_payment_needs_refund`                                                    | Worker logs, `payment_events.outcome`                   | A booking was paid twice (for example two tabs on two gateways). Refund the second payment in that gateway's dashboard                    |
| `payments.active_gateway_not_configured`                                                     | Worker logs                                             | The gateway chosen in Admin → Payments lost its keys: add them back or switch to a backup                                                 |
| `email.failed`                                                                               | Worker logs                                             | Resend key/domain issue; user requests are unaffected                                                                                     |
| `auth.register confirmation_email_failed`                                                    | Worker logs                                             | "Confirm email" is on and the email could not be sent, so no account was created: turn it off or set up custom SMTP (step 1)              |
| `auth.login failed` / `auth.register failed` with `status` 0 or ≥ 500, or `keepalive.failed` | Worker logs                                             | Supabase is unreachable: check the project is not paused (Dashboard → Restore project) and status.supabase.com                            |
| `auth.login profile_missing`                                                                 | Worker logs                                             | An auth user has no `profiles` row; check `handle_new_user()` and the profiles grants                                                     |
| `Failed to find Server Action "…"` (POST 404, `UnrecognizedActionError` in the browser)      | Worker logs                                             | A tab opened before a deploy posted an action id the new build does not have; expected without skew protection (step 7); the user reloads |
| Listing stuck in `pending`                                                                   | `/admin/listings`                                       | Admin approves/rejects; owner is notified and emailed                                                                                     |
| User locked out                                                                              | `/admin/users`                                          | Reactivate via the row action (audited)                                                                                                   |
| Partner waiting for approval                                                                 | `/admin/partners`                                       | Approve or reject; only an approved partner can add owner leads                                                                           |
| Referral reward pending                                                                      | `/admin/referrals`                                      | Approve or reject; approved rewards go to the referrer's wallet                                                                           |
| Wallet withdrawal requested                                                                  | `/admin/wallets`                                        | Pay it by hand to the details in `/admin/payouts`, then mark it paid with the bank or UPI reference                                       |
| Booking token paid                                                                           | `/admin/payments`                                       | Pay the owner by hand to the details in `/admin/payouts`; the app does not record this payout yet                                         |
| `wallet.holds_released`, `auth.pending_released`                                             | Worker logs (hourly cron)                               | Normal: stale wallet holds given back, sign-ups unconfirmed for 24 h removed                                                              |
| `wallet.hold_release skipped` / `failed`                                                     | Worker logs (hourly cron)                               | `SUPABASE_SECRET_KEY` missing or refused; wallet parts of abandoned orders stay held until fixed                                          |

Housekeeping: the daily Cron Trigger in `worker.ts` calls `purge_rate_limits()` to drop rate-limit windows
untouched for a day (needs `SUPABASE_SECRET_KEY`). Check Worker logs for `rate_limit.purged`; a
`rate_limit.purge skipped` or `rate_limit.purge failed` line means the secret is missing or Supabase refused it.

## 6. Security posture (summary)

- Authorization in Postgres: RLS on every table, column-level update grants, 17 SECURITY DEFINER RPCs that
  check the caller themselves (`is_admin()` or the row owner; the list is pinned by
  `supabase/tests/200_advisor_rpc_guards.sql`). Tested in `supabase/tests/*.sql` on every CI run.
- New tables are not granted to API roles automatically on the Mumbai project: each migration grants
  them explicitly (`service_role` through migration 0037's default privileges).
- Supabase returns at most 1,000 rows per request: counts and sums use `count` head queries or Postgres
  aggregates (migration 0035), never rows loaded into JavaScript.
- Service-role key only in `lib/supabase/admin.ts` behind `server-only`; CI scans the client bundle for secret values.
- Rate limits (Postgres fixed window, hashed IP, email or user id) on register, login, password reset,
  confirmation resend, contact, booking requests, payment orders and status checks, payout details,
  password change, account deletion, phone change, partner leads and wallet withdrawals
  (`lib/security/rate-limit.rules.ts`). Supabase Auth's own limits apply per visitor through IP forwarding.
- Security headers via `next.config.ts` + `public/_headers`: HSTS preload, CSP (self + Cashfree SDK + Zoho widget), `frame-ancestors 'none'`, nosniff.
- Payments: a status changes only after the gateway's own API confirms it (webhooks and the browser only
  trigger a check); Cashfree and Zoho webhook signatures verified in constant time; webhooks idempotent per
  gateway event id. Owner bank account numbers are AES-256-GCM encrypted and never readable through the API.
