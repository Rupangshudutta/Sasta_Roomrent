import "server-only";

import { createClient } from "@supabase/supabase-js";

import { publicEnv } from "@/lib/config/public-env";
import { serverEnv } from "@/lib/config/server-env";
import type { Database } from "@/types/database.types";

import { timedFetch } from "./timed-fetch";

const instrumentedFetch = timedFetch(serverEnv.SUPABASE_TIMING_LOG);

/**
 * Cookie-less client that always runs as the `anon` role.
 *
 * Use it only for data that is identical for every visitor (reference data, approved
 * listings), because only then may the result be cached across requests. It cannot
 * read cookies, so it is safe inside `sharedCache` (lib/cache/shared-cache.ts), and RLS
 * still applies exactly as for a signed-out visitor.
 */
export function createPublicClient() {
  return createClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      ...(instrumentedFetch ? { global: { fetch: instrumentedFetch } } : {}),
    },
  );
}

/** Cache tag for public reference data; pass to invalidateSharedCache after an edit. */
export const PUBLIC_DATA_TAG = "public-data";
