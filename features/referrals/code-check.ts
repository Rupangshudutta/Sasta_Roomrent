import "server-only";

import { logger } from "@/lib/logging/logger";
import { createServiceRpcClient } from "@/lib/supabase/service-rpc";

/**
 * Whether `code` belongs to a live, non-admin account (referral_code_exists, migration 0034).
 *
 * Used by sign-up to tell the person a typed code is wrong before an account exists, because a
 * code can never be added later. handle_new_user() ignores an unknown code on its own, so on any
 * error this returns null and sign-up carries on without blocking anyone.
 */
export async function referralCodeExists(code: string): Promise<boolean | null> {
  const supabase = await createServiceRpcClient();
  const { data, error } = await supabase.rpc("referral_code_exists", { p_code: code });
  if (error) {
    logger.warn("auth.register referral_check_unavailable", { code: error.code });
    return null;
  }
  return data === true;
}
