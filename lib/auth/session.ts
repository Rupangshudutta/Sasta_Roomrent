import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database.types";

export type UserRole = Database["public"]["Enums"]["user_role"];

export type CurrentUser = {
  id: string;
  email: string | null;
  role: UserRole;
  firstName: string;
  lastName: string;
  phone: string | null;
  avatarUrl: string | null;
  isActive: boolean;
};

/**
 * Verified JWT claims for this request, or null. With the project's asymmetric (ECC) signing
 * key, `getClaims()` checks the signature locally against the cached JWKS, so this costs no
 * database round trip. proxy.ts has already refreshed an expiring token before rendering.
 */
const getVerifiedClaims = cache(async (): Promise<{ sub: string; email?: unknown } | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims.sub) return null;
  return { sub: data.claims.sub, email: data.claims.email };
});

/**
 * The signed-in user for the current request, or null.
 *
 * - `getClaims()` verifies the JWT signature (not just decodes it), so the `sub`
 *   can be trusted. We never use `getSession()` for authorization.
 * - The profile row is read under RLS ("profiles: read own or admin") by the verified
 *   `sub`, so a user can only ever resolve their own role here.
 * - `cache()` dedupes the lookup within one render tree, so layouts, pages and
 *   components can all call this without extra round trips.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const claims = await getVerifiedClaims();
  if (!claims) return null;

  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, role, first_name, last_name, phone, avatar_url, is_active")
    .eq("id", claims.sub)
    .maybeSingle();

  if (!profile) return null;

  return {
    id: profile.id,
    email: typeof claims.email === "string" ? claims.email : null,
    role: profile.role,
    firstName: profile.first_name,
    lastName: profile.last_name,
    phone: profile.phone,
    avatarUrl: profile.avatar_url,
    isActive: profile.is_active,
  };
});

/**
 * The signed-in user's id without loading the profile. Use it when RLS does the scoping
 * (favorites, notifications) so those queries can run in parallel with getCurrentUser()
 * instead of after it.
 */
export const getAuthUserId = cache(async (): Promise<string | null> => {
  const claims = await getVerifiedClaims();
  return claims?.sub ?? null;
});

/**
 * Where everyone lands after signing in, confirming their email or resetting their password
 * (issue #52): the home page, whatever their role, so they can start searching straight away.
 * A same-origin `?next=` path still wins. The dashboard stays one click away in the header.
 */
export const SIGNED_IN_LANDING = "/" as const;

/** Each role's own dashboard: the header link and where the role guard sends a wrong role. */
export function homePathForRole(role: UserRole): "/dashboard" | "/owner" | "/partner" | "/admin" {
  switch (role) {
    case "admin":
      return "/admin";
    case "owner":
      return "/owner";
    case "partner":
      return "/partner";
    default:
      return "/dashboard";
  }
}
