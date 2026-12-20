"use server";

import type { Route } from "next";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { fail, formDataToObject, fromZodError, ok, type ActionResult } from "@/lib/actions/result";
import { getCurrentUser, homePathForRole } from "@/lib/auth/session";
import { publicEnv } from "@/lib/config/public-env";
import { logger } from "@/lib/logging/logger";
import { createClient } from "@/lib/supabase/server";
import {
  checkRateLimit,
  clientIdentifier,
  rateLimitedMessage,
  rateLimitRules,
} from "@/lib/security/rate-limit";

import { isSignUpDatabaseError, mapSignInError, mapSignUpError, phoneTakenError } from "./errors";
import { referralCodeExists } from "@/features/referrals/code-check";

import { isPhoneOnAnotherAccount } from "./phone-check";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resendConfirmationSchema,
  resetPasswordSchema,
  safeNextPath,
} from "./schema";

/**
 * Auth Server Actions. Each one: parse → call Supabase Auth → map errors to a
 * user-facing message (./errors.ts) → redirect or return an ActionResult.
 *
 * Note on `redirect()`: it works by throwing a special error, so it must be
 * called outside try/catch blocks that would swallow it.
 */

export type RegisterResult = ActionResult<{ needsEmailConfirmation: boolean; email: string }>;

export async function registerAction(
  _prev: RegisterResult | undefined,
  formData: FormData,
): Promise<RegisterResult> {
  const parsed = registerSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const input = parsed.data;
  if (!(await checkRateLimit(rateLimitRules.register)))
    return fail("rate_limited", rateLimitedMessage);

  // A sign-up nobody confirmed keeps its email and number until the hourly cleanup
  // (release_expired_pending_signups, 0030) removes it, 24 hours after its last link. Never
  // removed from here: this runs on a visitor's input, and the number is not verified.

  // One account per mobile number (0029). Checked before Supabase Auth so no auth user is
  // created and no confirmation email goes out for a number that is already taken.
  if ((await isPhoneOnAnotherAccount(input.phone, input.email)) === true) {
    return fail(phoneTakenError.code, phoneTakenError.message, phoneTakenError.fieldErrors);
  }

  // A referral code can only be given at sign-up (0034), so a mistyped one is caught here,
  // while the person can still fix it. If the check itself is down, sign-up goes ahead and the
  // database ignores a code it does not know.
  const referralCode = input.referralCode || undefined;
  if (referralCode && (await referralCodeExists(referralCode)) === false) {
    return fail("validation", "Please fix the highlighted fields.", {
      referralCode: ["This referral code was not found. Check it, or leave the field empty."],
    });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}/auth/confirm`,
      // Read by the handle_new_user() trigger to create the profile row.
      data: {
        role: input.role,
        first_name: input.firstName,
        last_name: input.lastName,
        phone: input.phone,
        business_name: input.role === "owner" ? input.businessName : undefined,
        business_type: input.role === "owner" ? input.businessType : undefined,
        experience: input.role === "owner" ? input.experience : undefined,
        work_area: input.role === "partner" ? input.workArea || undefined : undefined,
        referral_code: referralCode,
      },
    },
  });

  if (error) {
    // Two sign-ups with one number at the same moment: the second fails on the unique index
    // inside handle_new_user(), which Supabase Auth reports only as a generic database error.
    if (
      isSignUpDatabaseError(error) &&
      (await isPhoneOnAnotherAccount(input.phone, input.email)) === true
    ) {
      return fail(phoneTakenError.code, phoneTakenError.message, phoneTakenError.fieldErrors);
    }
    const mapped = mapSignUpError(error);
    return fail(mapped.code, mapped.message, mapped.fieldErrors);
  }

  // Supabase returns an empty identities array when the email is already taken
  // and confirmations are on (it does not leak that via an error).
  if (data.user && data.user.identities?.length === 0) {
    return fail("conflict", "An account with this email already exists. Try signing in instead.", {
      email: ["Already registered"],
    });
  }

  if (data.session) {
    redirect(homePathForRole(input.role));
  }
  return ok({ needsEmailConfirmation: true, email: input.email });
}

export type ResendConfirmationResult = ActionResult<{ email: string }>;

/**
 * Sends the sign-up confirmation email again. Supabase Auth answers the same way whether or not
 * the address has an account waiting, and so does this action, so it cannot be used to find out
 * who has signed up. Only rate limits are reported.
 */
export async function resendConfirmationAction(
  _prev: ResendConfirmationResult | undefined,
  formData: FormData,
): Promise<ResendConfirmationResult> {
  const parsed = resendConfirmationSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const { email } = parsed.data;
  if (
    !(await checkRateLimit(rateLimitRules.resendConfirmationIp)) ||
    !(await checkRateLimit(rateLimitRules.resendConfirmation, email))
  )
    return fail("rate_limited", rateLimitedMessage);

  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}/auth/confirm` },
  });
  if (error && (error.status === 429 || error.code === "over_email_send_rate_limit")) {
    return fail("rate_limited", "Please wait a minute before asking for another email.");
  }
  if (error) {
    logger.error("auth.resendConfirmation failed", {
      code: error.code ?? null,
      status: error.status ?? null,
    });
    // The mail provider or Auth itself is down: say so rather than claim an email went out.
    if (error.status === undefined || error.status === 0 || error.status >= 500) {
      return fail("upstream", "We could not send the email right now. Please try again later.");
    }
  }
  return ok({ email });
}

export type LoginResult = ActionResult<undefined>;

export async function loginAction(
  _prev: LoginResult | undefined,
  formData: FormData,
): Promise<LoginResult> {
  const parsed = loginSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const ip = await clientIdentifier();
  const email = parsed.data.email.trim().toLowerCase();
  if (
    !(await checkRateLimit(rateLimitRules.loginIp, ip)) ||
    !(await checkRateLimit(rateLimitRules.login, `${ip}|${email}`))
  )
    return fail("rate_limited", rateLimitedMessage);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    const mapped = mapSignInError(error);
    return fail(mapped.code, mapped.message, mapped.fieldErrors);
  }

  const user = await getCurrentUser();
  if (!user) {
    // Auth accepted the password but no profile row could be read: a missing
    // handle_new_user() row or a failed profiles query. Never expected, so log it.
    logger.error("auth.login profile_missing");
    await supabase.auth.signOut();
    return fail("unknown", "Your account is not fully set up. Please contact support.");
  }
  if (!user.isActive) {
    await supabase.auth.signOut();
    return fail("forbidden", "This account has been suspended. Please contact support.");
  }

  redirect(safeNextPath(parsed.data.next, homePathForRole(user.role)) as Route);
}

/**
 * Signs out this device only (`scope: "local"`): logging out on a phone should
 * not end the laptop session too. If Supabase cannot remove the session (e.g. a
 * network error reading it), the auth cookies are deleted by hand so the user is
 * never left half signed in. `revalidatePath` drops every cached RSC payload so
 * no signed-in UI survives in the client router cache.
 */
export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) {
    logger.warn("auth.signOut failed", { code: error.code ?? null, status: error.status ?? null });
    const cookieStore = await cookies();
    for (const { name } of cookieStore.getAll()) {
      if (name.startsWith("sb-") && name.includes("-auth-token")) cookieStore.delete(name);
    }
  }
  revalidatePath("/", "layout");
  redirect("/");
}

export type ForgotPasswordResult = ActionResult<{ email: string }>;

export async function forgotPasswordAction(
  _prev: ForgotPasswordResult | undefined,
  formData: FormData,
): Promise<ForgotPasswordResult> {
  const parsed = forgotPasswordSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  if (
    !(await checkRateLimit(rateLimitRules.forgotPasswordIp)) ||
    !(await checkRateLimit(rateLimitRules.forgotPassword, parsed.data.email.trim().toLowerCase()))
  )
    return fail("rate_limited", rateLimitedMessage);

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}/auth/confirm?next=/reset-password`,
  });
  if (error && error.status === 429) {
    return fail("rate_limited", "Too many attempts. Please wait a minute and try again.");
  }
  if (error) {
    console.error("auth.forgotPassword failed", { code: error.code, status: error.status });
  }
  // Always succeed from the user's point of view so the form cannot be used to
  // enumerate registered emails.
  return ok({ email: parsed.data.email });
}

export type ResetPasswordResult = ActionResult<undefined>;

export async function resetPasswordAction(
  _prev: ResetPasswordResult | undefined,
  formData: FormData,
): Promise<ResetPasswordResult> {
  const parsed = resetPasswordSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims.sub) {
    return fail("unauthenticated", "This reset link has expired. Please request a new one.");
  }
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "same_password") {
      return fail("validation", "Choose a password you have not used before.", {
        password: [error.message],
      });
    }
    return fail("upstream", "We could not update your password. Please request a new link.");
  }

  const user = await getCurrentUser();
  redirect(user ? homePathForRole(user.role) : "/login");
}
