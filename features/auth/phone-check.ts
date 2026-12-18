import "server-only";

import { logger } from "@/lib/logging/logger";
import { createServiceRpcClient } from "@/lib/supabase/service-rpc";

/**
 * Asks the database whether `phone` already belongs to an account other than the one
 * registering with `email` (phone_belongs_to_other_account, migration 0029).
 *
 * This is only for a friendly message before Supabase Auth creates anything. The unique
 * index on profiles.phone is the real rule, so on any error this returns null and the
 * caller carries on: the index still rejects a duplicate.
 *
 * The RPC is service-role only, so it goes through the secret-key client.
 */
export async function isPhoneOnAnotherAccount(
  phone: string,
  email: string,
): Promise<boolean | null> {
  const supabase = await createServiceRpcClient();
  const { data, error } = await supabase.rpc("phone_belongs_to_other_account", {
    p_phone: phone,
    p_email: email,
  });
  if (error) {
    logger.warn("auth.register phone_check_unavailable", { code: error.code });
    return null;
  }
  return data === true;
}
