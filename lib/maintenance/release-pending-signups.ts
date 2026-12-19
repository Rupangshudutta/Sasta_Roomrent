import { logger } from "../logging/logger";

/**
 * Removes sign-ups that were sent a confirmation link more than 24 hours ago and never
 * confirmed (release_expired_pending_signups(), migration 0030, service role only), so a
 * mistyped email does not lock a mobile number away for good. Every rule and the delete itself
 * live in that one SQL function; this only calls it. Runs hourly from the Cron Trigger in
 * `worker.ts`.
 *
 * Same constraints as purge-rate-limits.ts: config comes in as arguments (Workers `env`),
 * relative imports only, and a failure is logged, never thrown, so the cron run carries on.
 */
const TIMEOUT_MS = 20_000;

export async function releasePendingSignups(config: {
  supabaseUrl: string | undefined;
  secretKey: string | undefined;
}): Promise<void> {
  const { supabaseUrl, secretKey } = config;
  if (!supabaseUrl || !secretKey) {
    logger.warn("auth.pending_release skipped", { reason: "missing SUPABASE_SECRET_KEY or URL" });
    return;
  }
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/release_expired_pending_signups`, {
      method: "POST",
      headers: {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) {
      logger.info("auth.pending_released", { accounts: Number(await response.text()) });
    } else {
      logger.error("auth.pending_release failed", { status: response.status });
    }
  } catch (error) {
    logger.error("auth.pending_release failed", {
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}
