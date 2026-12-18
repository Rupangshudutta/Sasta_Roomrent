import "server-only";

import { cookies } from "next/headers";

import { logger } from "@/lib/logging/logger";
import { createClient } from "@/lib/supabase/server";

/**
 * Ends this device's session (`scope: "local"`). If Supabase cannot remove it (network error,
 * or the session was already revoked, as after an account deletion), the auth cookies are
 * deleted by hand so the browser is never left half signed in.
 */
export async function endLocalSession(context: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (!error) return;
  logger.warn(`${context} signOut_failed`, {
    code: error.code ?? null,
    status: error.status ?? null,
  });
  const cookieStore = await cookies();
  for (const { name } of cookieStore.getAll()) {
    if (name.startsWith("sb-") && name.includes("-auth-token")) cookieStore.delete(name);
  }
}
