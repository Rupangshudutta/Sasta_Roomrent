# Sasta Room — engineering conventions

Broker-free long-term room rental marketplace (India). Next.js 16 App Router + TypeScript +
Tailwind v4 + Supabase (Postgres/Auth/Storage, RLS) + Paysharp / Cashfree / Zoho Payments (admin switches payments on and picks one in Admin > Payments) + Cloudflare Workers
(via `@opennextjs/cloudflare`).
The full plan lives in the approved rebuild plan; the hand-written prototype we port from is in
`docs/prototype/` (reference only, never served).

## Commands

- `npm run dev` — local dev (Turbopack). `npm run build` — OpenNext Cloudflare build into `.open-next/`
  (it runs `npm run build:next` = `next build --webpack`, see below). `npm run preview` — serve that
  build in local workerd. `npm run deploy` — build and deploy the Worker.
- `npm run check` — typecheck + lint + format check + unit tests. Run before every commit.
- `npm run test:e2e` — Playwright against a local `next start` after `npm run build:next`
  (or `PLAYWRIGHT_BASE_URL=<deploy>`).
- `npm run db:types` — regenerate `types/database.types.ts` from the local Supabase schema.

## Non-negotiables

- **Authorization is enforced in Postgres (RLS, constraints, triggers, RPCs)** and re-checked in
  Server Actions. UI never decides access.
- Every write goes through a Server Action or Route Handler with a zod schema in
  `features/<domain>/schema.ts`. Return typed results `{ ok: true, data } | { ok: false, code, message, fieldErrors? }`;
  never throw raw errors to the client.
- The service-role key is used only in `lib/supabase/admin.ts` (`import "server-only"`). One exception:
  `lib/supabase/auth-ip-forwarding.ts` puts it on requests to our own `/auth/v1/` endpoints so Supabase
  rate limits Auth per visitor IP (issue #33); database and storage requests never get it.
  `NEXT_PUBLIC_*` is the only thing allowed in client code.
- No `any`, no `console.log` (use `console.warn/error` or the logger), `eqeqeq`.
- Config that was hard-coded in the prototype (cities, amenities, support phone, commission) lives in
  DB tables or `lib/config`, never in components.
- Money: `numeric(10,2)` INR. Time: `timestamptz`, displayed in `Asia/Kolkata`.
- Emails are best-effort: a failed email never fails the user's request.
- Supabase returns at most 1,000 rows per request: never count or sum by loading rows in JS; use a
  `count: "exact", head: true` query or a Postgres aggregate RPC (migration 0035).
- Migrations: the Mumbai project does not grant new tables to API roles by itself, so grant each new
  table to `anon` / `authenticated` explicitly (`service_role` is covered by 0037's default privileges).
  Migrations are applied only by the manual Database migrate workflow, before the PR is merged.
- Hosting is Cloudflare Workers (OpenNext). Node runtime only: never `export const runtime = "edge"`.
  `proxy.ts` runs as OpenNext's Node middleware (experimental upstream; covered by the smoke test).
  Production builds stay on `next build --webpack` (the Netlify-era Turbopack packaging bug,
  opennextjs-netlify#3575, plus webpack being OpenNext's longest-supported path).
- Security headers live in `lib/config/security-headers.ts` (applied by `next.config.ts`) and are
  repeated in `public/_headers` for static assets; a unit test keeps them identical.
- Secrets go in the Worker's dashboard secrets, never in `wrangler.jsonc` `vars`. Keep the gzipped
  Worker under 3 MiB (Free plan); `npx wrangler deploy --dry-run` after a build prints the size.

## Layout

```
app/            routes, layouts, route handlers (thin)
features/<d>/   actions.ts · queries.ts · schema.ts · components/
components/ui/  design-system primitives (tokens in app/globals.css @theme)
lib/supabase/   client.ts · server.ts · admin.ts   lib/config/  env.ts · server-env.ts
supabase/       migrations/*.sql · seed.sql        tests/e2e/   Playwright
types/          database.types.ts (generated)      docs/        prototype + ADRs
```

## Next.js 16 specifics

- `proxy.ts` replaced `middleware.ts` (Node runtime). `cookies()`, `headers()`, `params`,
  `searchParams` are async. Typed routes are ON: type nav config as `Route`, make link components generic
  over `Route<T>`, and cast only runtime-built strings (query builders, DB hrefs).
- Read `node_modules/next/dist/docs/` before using an API you are not sure about.

## Git

- Work on `Rupangshu-Dev`; `main` is production. Conventional commit messages; explain the why.
- Never commit `.env*` except `.env.example`.
