import type { User } from "@supabase/supabase-js";

/**
 * How long an unconfirmed sign-up keeps its email and mobile number to itself.
 *
 * With "Confirm email" on, Supabase Auth creates the auth user (and handle_new_user() the
 * profile, with its unique phone, 0029) before the address is proven. Without a limit, a
 * mistyped email would lock the person's mobile number to an account nobody can ever confirm,
 * and anyone could park another person's number or email on a fake sign-up for good.
 *
 * Keep this at least as long as the confirmation link lives (Supabase: Authentication → Sign In /
 * Providers → Email → "Email OTP Expiration", 3600 s by default and in supabase/config.toml), so
 * a sign-up is only released once its link can no longer be used anyway. Each resend restarts it.
 */
export const pendingSignupHoldSeconds = 60 * 60;

/** The fields of an auth user that decide whether it is a sign-up nobody ever finished. */
export type PendingSignupCandidate = Pick<
  User,
  | "email_confirmed_at"
  | "phone_confirmed_at"
  | "confirmed_at"
  | "last_sign_in_at"
  | "invited_at"
  | "confirmation_sent_at"
  | "created_at"
  | "banned_until"
  | "deleted_at"
>;

function time(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * True only for an account that was never confirmed, never signed in, was not invited by an
 * admin, is not banned or soft-deleted, and whose last confirmation email went out longer than
 * `holdSeconds` ago. Anything unusual (a missing or unreadable date) keeps the account.
 */
export function isReleasablePendingSignup(
  user: PendingSignupCandidate,
  now: number,
  holdSeconds: number = pendingSignupHoldSeconds,
): boolean {
  if (user.email_confirmed_at || user.phone_confirmed_at || user.confirmed_at) return false;
  if (user.last_sign_in_at || user.invited_at) return false;
  if (user.banned_until || user.deleted_at) return false;
  const lastSent = time(user.confirmation_sent_at) ?? time(user.created_at);
  if (lastSent === null) return false;
  return now - lastSent > holdSeconds * 1000;
}
