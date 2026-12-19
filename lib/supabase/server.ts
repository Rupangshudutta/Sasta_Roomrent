import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";

import { publicEnv } from "@/lib/config/public-env";
import { serverEnv } from "@/lib/config/server-env";
import type { Database } from "@/types/database.types";

import { trustedClientIp, withAuthIpForwarding } from "./auth-ip-forwarding";
import { timedFetch } from "./timed-fetch";

const instrumentedFetch = timedFetch(serverEnv.SUPABASE_TIMING_LOG);

/**
 * Server-side Supabase client bound to the current request's cookies.
 *
 * Create a new one per request (never cache at module scope): it carries the
 * caller's JWT, so every query runs under that user's Row Level Security.
 *
 * `setAll` can throw when called from a Server Component (Next.js forbids
 * writing cookies there). That is expected: proxy.ts refreshes the session and
 * writes cookies for every request, so a failed write here is harmless.
 *
 * Auth calls (sign-up, sign-in, password reset, email links) carry the visitor's IP so Supabase
 * rate limits them per visitor, not per Worker (./auth-ip-forwarding.ts). Database queries
 * keep the publishable key.
 */
export async function createClient() {
  const cookieStore = await cookies();
  const fetchForClient = withAuthIpForwarding({
    supabaseUrl: publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    secretKey: serverEnv.SUPABASE_SECRET_KEY,
    clientIp: trustedClientIp(await headers()),
    baseFetch: instrumentedFetch,
  });

  return createServerClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Called from a Server Component; proxy.ts owns cookie refresh there.
          }
        },
      },
      ...(fetchForClient ? { global: { fetch: fetchForClient } } : {}),
    },
  );
}
