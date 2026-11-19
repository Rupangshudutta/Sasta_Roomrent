// Wrangler custom build (`build.command` in wrangler.jsonc). Wrangler runs it before
// `deploy`, `versions upload` and `preview`.
//
// Why: Workers Builds runs `npx wrangler preview` on PR branches with an empty build command
// (Previews Base), so nothing would produce `.open-next/` and `worker.ts` could not resolve
// `./.open-next/worker.js`. Building here covers `wrangler preview` and `versions upload`.
// It cannot cover production's `wrangler deploy`: in an OpenNext project that hands over to
// `opennextjs-cloudflare deploy` before any custom build runs, and that command needs an
// existing build. So production keeps the dashboard build command `npm run build` (LAUNCH.md).
//
// It only builds inside Workers Builds (WORKERS_CI=1) and only when the output is missing.
// So a dashboard build command of `npm run build` is not repeated, and a local
// `npm run deploy` (which already built) does not build twice.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

if (process.env.WORKERS_CI !== "1") process.exit(0);
if (existsSync(".open-next/worker.js")) {
  console.warn("workers-ci-build: .open-next/worker.js exists, skipping build");
  process.exit(0);
}

// Inlined into the bundle by `next build`, so they must be Workers Builds *build* variables
// (Settings → Build → Variables and secrets), not only runtime secrets. Fail with their names
// instead of a stack trace from lib/config/env.ts.
const required = [
  "NEXT_PUBLIC_SITE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
];
const missing = required.filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(
    `workers-ci-build: missing build variables ${missing.join(", ")}. Add them under ` +
      "Workers & Pages → sasta-roomrent → Settings → Build → Variables and secrets (LAUNCH.md §1).",
  );
  process.exit(1);
}

const result = spawnSync("npm", ["run", "build"], { stdio: "inherit", shell: true });
process.exit(result.status ?? 1);
