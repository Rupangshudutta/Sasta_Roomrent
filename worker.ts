/**
 * Cloudflare Worker entry point (`main` in wrangler.jsonc).
 *
 * Wraps the OpenNext-generated worker so the same deployment can also answer Cron Triggers:
 * `fetch` is OpenNext's handler unchanged. `scheduled` runs two crons (wrangler.jsonc):
 * the daily one (00:00 UTC) does the Supabase keep-alive and the rate-limit purge, the hourly one
 * (minute 30) releases sign-ups nobody confirmed within 24 hours (issue #36) and gives back the
 * wallet part of token orders left open for over an hour (issue #46).
 *
 * `.open-next/worker.js` only exists after `opennextjs-cloudflare build`, so this file is
 * imported with `@ts-expect-error` (no types; absent before a build) and bundled by Wrangler.
 */
// @ts-expect-error generated at build time
import { default as handler } from "./.open-next/worker.js";
import { keepDatabaseAwake } from "./lib/maintenance/keep-database-awake";
import { purgeRateLimits } from "./lib/maintenance/purge-rate-limits";
import { releasePendingSignups } from "./lib/maintenance/release-pending-signups";
import { releaseWalletHolds } from "./lib/maintenance/release-wallet-holds";

interface Env {
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
}

/** Must match `triggers.crons` in wrangler.jsonc. */
const HOURLY_CRON = "30 * * * *";

const worker = {
  fetch: handler.fetch,

  async scheduled(
    controller: { cron?: string },
    env: Env,
    ctx: { waitUntil(p: Promise<unknown>): void },
  ) {
    if (controller.cron === HOURLY_CRON) {
      const config = {
        supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
        secretKey: env.SUPABASE_SECRET_KEY,
      };
      ctx.waitUntil(releasePendingSignups(config));
      ctx.waitUntil(releaseWalletHolds(config));
      return;
    }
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
