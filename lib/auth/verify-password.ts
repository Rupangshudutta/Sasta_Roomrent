import "server-only";

import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";

import { publicEnv } from "@/lib/config/public-env";
import { serverEnv } from "@/lib/config/server-env";
import { logger } from "@/lib/logging/logger";
import { trustedClientIp, withAuthIpForwarding } from "@/lib/supabase/auth-ip-forwarding";
import { timedFetch } from "@/lib/supabase/timed-fetch";
import type { Database } from "@/types/database.types";

const instrumentedFetch = timedFetch(serverEnv.SUPABASE_TIMING_LOG);

export type PasswordCheck = "ok" | "wrong" | "unavailable";

/**
 * Checks that `password` is the signed-in user's current password before a sensitive step
 * (changing the password, deleting the account), so a borrowed unlocked phone or a stolen
 * session cookie is not enough on its own.
 *
 * How: a sign-in with a throwaway client that has no cookies, so the user's own session is
 * never touched. The client carries the visitor's IP to Supabase Auth (issue #33); otherwise
 * every re-check on the site would count against our Worker's one sign-in rate limit. The
 * session the check creates is ended straight away.
 *
 * `context` names the caller in logs. Returns "unavailable" when Supabase Auth itself fails, so
 * the caller can say "try again" instead of "wrong password".
 */
export async function verifyCurrentPassword(
  user: { id: string; email: string },
  password: string,
  context: string,
): Promise<PasswordCheck> {
  const forwardingFetch = withAuthIpForwarding({
    supabaseUrl: publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    secretKey: serverEnv.SUPABASE_SECRET_KEY,
    clientIp: trustedClientIp(await headers()),
    baseFetch: instrumentedFetch,
  });
  const verifier = createClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      ...(forwardingFetch ? { global: { fetch: forwardingFetch } } : {}),
    },
  );

  const { data, error } = await verifier.auth.signInWithPassword({ email: user.email, password });
  if (error) {
    if (error.code === "invalid_credentials") return "wrong";
    logger.error(`${context} reauth_failed`, {
      code: error.code ?? null,
      status: error.status ?? null,
    });
    return "unavailable";
  }
  // The check created a session of its own; end it so it does not linger.
  await verifier.auth.signOut({ scope: "local" });
  // Never expected (the email came from this user's own verified token), but a password that
  // opens some other account must not count as this user's.
  return data.user?.id === user.id ? "ok" : "wrong";
}
