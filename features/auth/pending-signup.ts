import "server-only";

import { logger } from "@/lib/logging/logger";
import { createAdminClient, isAdminClientConfigured } from "@/lib/supabase/admin";

import { isReleasablePendingSignup } from "./pending-signup.rules";

/**
 * Before a new sign-up, removes earlier sign-ups with the same email or mobile number that were
 * never confirmed and whose confirmation link has run out (rules in ./pending-signup.rules.ts).
 * That lets someone who mistyped their email sign up again with the right one and the same
 * number, and stops a fake sign-up from holding another person's email or number for ever.
 *
 * Only unconfirmed accounts that never signed in are touched, so there is no data behind them
 * besides the profile rows that cascade from auth.users. A confirmed account is never removed.
 *
 * Best-effort: without the secret key, or on any error, nothing is removed and sign-up carries
 * on exactly as before (the unique indexes from 0029 still decide).
 */
export async function releaseExpiredPendingSignups(email: string, phone: string): Promise<void> {
  if (!isAdminClientConfigured()) return;
  try {
    const admin = createAdminClient();
    // Two parameterised lookups rather than one PostgREST `or=` filter built from user input.
    const [byEmail, byPhone] = await Promise.all([
      admin.from("profiles").select("id").eq("email", email).limit(5),
      admin.from("profiles").select("id").eq("phone", phone).limit(5),
    ]);
    if (byEmail.error || byPhone.error) {
      logger.warn("auth.register pending_lookup_failed", {
        code: byEmail.error?.code ?? byPhone.error?.code ?? null,
      });
      return;
    }
    const ids = new Set([...byEmail.data, ...byPhone.data].map((row) => row.id));
    const now = Date.now();
    for (const id of ids) {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (error || !data.user) continue;
      if (!isReleasablePendingSignup(data.user, now)) continue;
      // Hard delete: the account was never usable, and its profile rows cascade with it.
      const { error: deleteError } = await admin.auth.admin.deleteUser(id);
      if (deleteError) {
        logger.warn("auth.register pending_release_failed", {
          code: deleteError.code ?? null,
          status: deleteError.status ?? null,
        });
        continue;
      }
      logger.info("auth.register pending_signup_released", {
        matched: byEmail.data.some((row) => row.id === id) ? "email" : "phone",
      });
    }
  } catch (error) {
    logger.warn("auth.register pending_release_error", {
      name: error instanceof Error ? error.name : "unknown",
    });
  }
}
