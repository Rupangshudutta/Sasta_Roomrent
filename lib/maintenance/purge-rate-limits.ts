import { logger } from "../logging/logger";

/**
 * Deletes rate-limit windows older than a day (purge_rate_limits(), service role only).
 * Without it public.rate_limits gains a row for every IP, email and user that ever hit a
 * limited action and never shrinks. Runs daily from the Cron Trigger in `worker.ts`.
 *
 * Same constraints as keep-database-awake.ts: config comes in as arguments (Workers `env`),
 * relative imports only.
 */
const TIMEOUT_MS = 10_000;

export async function purgeRateLimits(config: {
  supabaseUrl: string | undefined;
  secretKey: string | undefined;
}): Promise<void> {
  const { supabaseUrl, secretKey } = config;
  if (!supabaseUrl || !secretKey) {
    logger.warn("rate_limit.purge skipped", { reason: "missing SUPABASE_SECRET_KEY or URL" });
    return;
  }
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/purge_rate_limits`, {
      method: "POST",
      headers: {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) logger.info("rate_limit.purged", { rows: Number(await response.text()) });
    else logger.error("rate_limit.purge failed", { status: response.status });
  } catch (error) {
    logger.error("rate_limit.purge failed", {
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}
