import { logger } from "../logging/logger";

/**
 * Gives back the wallet part of booking-token orders left open for over an hour
 * (release_stale_wallet_holds(), migration 0036, service role only), so a closed tab does not
 * keep a room seeker's wallet money locked. If such an order is still paid later, the database
 * takes the money again. Runs hourly from the Cron Trigger in `worker.ts`.
 *
 * Same constraints as release-pending-signups.ts: config comes in as arguments (Workers `env`),
 * relative imports only, and a failure is logged, never thrown, so the cron run carries on.
 */
const TIMEOUT_MS = 20_000;

export async function releaseWalletHolds(config: {
  supabaseUrl: string | undefined;
  secretKey: string | undefined;
}): Promise<void> {
  const { supabaseUrl, secretKey } = config;
  if (!supabaseUrl || !secretKey) {
    logger.warn("wallet.hold_release skipped", { reason: "missing SUPABASE_SECRET_KEY or URL" });
    return;
  }
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/release_stale_wallet_holds`, {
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
      logger.info("wallet.holds_released", { payments: Number(await response.text()) });
    } else {
      logger.error("wallet.hold_release failed", { status: response.status });
    }
  } catch (error) {
    logger.error("wallet.hold_release failed", {
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}
