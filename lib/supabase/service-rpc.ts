import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logging/logger";
import type { Database } from "@/types/database.types";

import { createAdminClient, isAdminClientConfigured } from "./admin";
import { createClient } from "./server";

let warnedMissingKey = false;

/**
 * Client for the RPCs that only `service_role` may execute since migration 0023
 * (consume_rate_limit, increment_property_view). Callers do their own checks first; the
 * functions themselves only touch the row they are given.
 *
 * Until SUPABASE_SECRET_KEY is configured this falls back to the request's own client, which
 * keeps working only while 0023 is not applied. The one-time warning makes a missing key
 * visible in Workers Logs; the db-migrate workflow refuses to apply 0023 without it.
 */
export async function createServiceRpcClient(): Promise<SupabaseClient<Database>> {
  if (isAdminClientConfigured()) return createAdminClient();
  if (!warnedMissingKey) {
    warnedMissingKey = true;
    logger.warn("supabase.service_role_missing", { feature: "service_rpc" });
  }
  return createClient();
}
