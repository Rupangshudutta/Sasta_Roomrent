/**
 * Cloudflare Worker entry point (`main` in wrangler.jsonc).
 *
 * Wraps the OpenNext-generated worker so the same deployment can also answer Cron Triggers:
 * `fetch` is OpenNext's handler unchanged, `scheduled` runs the daily Supabase keep-alive
 * (formerly a Netlify scheduled function).
 *
 * `.open-next/worker.js` only exists after `opennextjs-cloudflare build`, so this file is
 * imported with `@ts-expect-error` (no types; absent before a build) and bundled by Wrangler.
 */
// @ts-expect-error generated at build time
import { default as handler } from "./.open-next/worker.js";
import { keepDatabaseAwake } from "./lib/maintenance/keep-database-awake";
import { purgeRateLimits } from "./lib/maintenance/purge-rate-limits";

interface Env {
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
}

const worker = {
  fetch: handler.fetch,

  async scheduled(_controller: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(
      keepDatabaseAwake({
        supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
        publishableKey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      }),
    );
    ctx.waitUntil(
      purgeRateLimits({
        supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
        secretKey: env.SUPABASE_SECRET_KEY,
      }),
    );
  },
};

export default worker;
