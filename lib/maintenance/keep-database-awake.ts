import { logger } from "../logging/logger";

/**
 * One small read against Supabase so the free-tier project is never paused for inactivity.
 * It was paused on 2026-10-22 and every sign-in and sign-up failed until it was restored by
 * hand. Runs daily from the Cloudflare Cron Trigger in `worker.ts` (and from the Netlify
 * scheduled function until the Netlify site is retired). Delete once Supabase is on a paid plan.
 *
 * Takes its config as arguments (not `process.env`) because the Workers `scheduled` handler
 * receives bindings and secrets on `env`. Relative imports only: `worker.ts` is bundled by
 * Wrangler, not by Next, so the `@/` alias is not guaranteed there.
 */
const TIMEOUT_MS = 10_000;

export async function keepDatabaseAwake(config: {
  supabaseUrl: string | undefined;
  publishableKey: string | undefined;
}): Promise<void> {
  const { supabaseUrl, publishableKey } = config;
  if (!supabaseUrl || !publishableKey) {
    logger.error("keepalive.misconfigured");
    return;
  }
  try {
    // Same anonymous, RLS-permitted read as /api/health.
    const response = await fetch(`${supabaseUrl}/rest/v1/platform_settings?select=id&id=eq.1`, {
      headers: { apikey: publishableKey },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) logger.info("keepalive.ok");
    else logger.error("keepalive.failed", { status: response.status });
  } catch (error) {
    logger.error("keepalive.failed", { error: error instanceof Error ? error.name : "unknown" });
  }
}
