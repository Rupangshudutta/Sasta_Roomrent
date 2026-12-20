"use server";

import type { PostgrestError } from "@supabase/supabase-js";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { fail, formDataToObject, fromZodError, ok, type ActionResult } from "@/lib/actions/result";
import { endLocalSession } from "@/lib/auth/end-local-session";
import { getCurrentUser, type CurrentUser } from "@/lib/auth/session";
import { verifyCurrentPassword } from "@/lib/auth/verify-password";
import { logger } from "@/lib/logging/logger";
import { checkRateLimit, rateLimitedMessage, rateLimitRules } from "@/lib/security/rate-limit";
import { createAdminClient, isAdminClientConfigured } from "@/lib/supabase/admin";
import { mapDatabaseError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { PROPERTY_PHOTOS_BUCKET } from "@/lib/supabase/storage";

import { phoneTakenError } from "@/features/auth/errors";

import {
  changePasswordSchema,
  deleteAccountSchema,
  ownerProfileSchema,
  profileSchema,
} from "./schema";

export type ProfileResult = ActionResult<undefined>;

/**
 * A number that belongs to another account is refused (0029), so an unlimited form would
 * tell anyone signed in which numbers have accounts. Changes are capped per user; saving the
 * profile with the same number does not count.
 */
async function phoneChangeAllowed(user: CurrentUser, phone: string): Promise<boolean> {
  if (phone === user.phone) return true;
  return checkRateLimit(rateLimitRules.phoneChange, user.id);
}

const phoneChangeLimitedMessage =
  "You have changed your mobile number too many times today. Please try again tomorrow.";

function profileUpdateFailed(error: PostgrestError): ProfileResult {
  // phone is the only unique column a user can write on profiles (0029).
  if (error.code === "23505") {
    return fail(phoneTakenError.code, phoneTakenError.message, phoneTakenError.fieldErrors);
  }
  const mapped = mapDatabaseError(error, "profile.update");
  return fail(mapped.code, mapped.message);
}

/** Name and phone for any role. Role, email and is_active are not editable here (column grants). */
export async function updateProfileAction(
  _prev: ProfileResult | undefined,
  formData: FormData,
): Promise<ProfileResult> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");

  const parsed = profileSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  if (!(await phoneChangeAllowed(user, parsed.data.phone)))
    return fail("rate_limited", phoneChangeLimitedMessage);

  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({
      first_name: parsed.data.firstName,
      last_name: parsed.data.lastName,
      phone: parsed.data.phone,
    })
    .eq("id", user.id);
  if (error) return profileUpdateFailed(error);
  revalidatePath("/", "layout");
  return ok(undefined, "Profile updated.");
}

export async function updateOwnerProfileAction(
  _prev: ProfileResult | undefined,
  formData: FormData,
): Promise<ProfileResult> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (user.role !== "owner" && user.role !== "admin")
    return fail("forbidden", "Owner accounts only.");

  const parsed = ownerProfileSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;
  if (!(await phoneChangeAllowed(user, v.phone)))
    return fail("rate_limited", phoneChangeLimitedMessage);

  const supabase = await createClient();
  const { error: profileError } = await supabase
    .from("profiles")
    .update({ first_name: v.firstName, last_name: v.lastName, phone: v.phone })
    .eq("id", user.id);
  if (profileError) return profileUpdateFailed(profileError);
  // Update first, insert only if the row is missing (e.g. an account promoted to owner
  // later). Not an upsert: PostgREST's merge upsert also SETs user_id, and end users
  // deliberately have no UPDATE privilege on that column.
  const details = {
    business_name: v.businessName,
    business_type: v.businessType,
    experience: v.experience || null,
    primary_location: v.primaryLocation || null,
    about: v.about || null,
  };
  const { data: updated, error: updateError } = await supabase
    .from("owner_profiles")
    .update(details)
    .eq("user_id", user.id)
    .select("user_id");
  let ownerError = updateError;
  if (!ownerError && (updated?.length ?? 0) === 0) {
    ({ error: ownerError } = await supabase
      .from("owner_profiles")
      .insert({ user_id: user.id, ...details }));
  }
  if (ownerError) {
    const mapped = mapDatabaseError(ownerError, "ownerProfile.update");
    return fail(mapped.code, mapped.message);
  }
  revalidatePath("/", "layout");
  return ok(undefined, "Profile updated.");
}

export async function changePasswordAction(
  _prev: ProfileResult | undefined,
  formData: FormData,
): Promise<ProfileResult> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (!user.email) return fail("unknown", "We could not read your email. Please sign in again.");
  const parsed = changePasswordSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  if (!(await checkRateLimit(rateLimitRules.changePassword, user.id)))
    return fail("rate_limited", rateLimitedMessage);

  // Checked on the server, so a borrowed unlocked phone cannot change the password (issue #52).
  const check = await verifyCurrentPassword(
    { id: user.id, email: user.email },
    parsed.data.currentPassword,
    "password.change",
  );
  if (check === "wrong") {
    return fail("validation", "Your current password is not correct.", {
      currentPassword: ["Incorrect password"],
    });
  }
  if (check === "unavailable") {
    return fail("upstream", "We could not check your password right now. Please try again.");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "same_password")
      return fail("validation", "Choose a password you have not used before.", {
        password: [error.message],
      });
    if (error.code === "reauthentication_needed") {
      return fail(
        "forbidden",
        "For security, please sign out and back in, then change your password.",
      );
    }
    return fail("upstream", "We could not change your password right now.");
  }
  return ok(undefined, "Password changed. Other devices will need to sign in again.");
}

/** Storage accepts many paths per call; batches keep each request small. */
const STORAGE_REMOVE_BATCH = 100;

/**
 * Deletes the signed-in tenant's or owner's account (issue #28).
 *
 * 1. Re-checks the password (lib/auth/verify-password.ts), so a borrowed unlocked phone or a
 *    stolen session cookie is not enough to delete someone's account.
 * 2. delete_account_data() (migration 0028) does every database change in one transaction and
 *    refuses while an accepted or active booking exists. Booking and payment rows are kept;
 *    the profile becomes an anonymised tombstone.
 * 3. Removes the listing photos from Storage (best effort: the rows are already gone and the
 *    paths are unguessable, so a leftover file is logged, not shown to the user).
 * 4. Soft-deletes the Supabase Auth user: email and phone are hashed, the password is cleared
 *    and every session is revoked. The row stays because profiles references it, and the email
 *    can register again.
 */
export async function deleteAccountAction(
  _prev: ProfileResult | undefined,
  formData: FormData,
): Promise<ProfileResult> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (user.role === "admin") {
    return fail("forbidden", "Admin accounts cannot be deleted here. Ask another admin first.");
  }
  if (!user.email) return fail("unknown", "We could not read your email. Please sign in again.");

  const parsed = deleteAccountSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  if (!(await checkRateLimit(rateLimitRules.deleteAccount, user.id)))
    return fail("rate_limited", rateLimitedMessage);

  if (!isAdminClientConfigured()) {
    logger.error("account.delete unavailable", { reason: "secret_key_missing" });
    return fail("upstream", "Account deletion is unavailable right now. Please try again later.");
  }

  const check = await verifyCurrentPassword(
    { id: user.id, email: user.email },
    parsed.data.currentPassword,
    "account.delete",
  );
  if (check === "wrong") {
    return fail("validation", "That password is not correct.", {
      currentPassword: ["Incorrect password"],
    });
  }
  if (check === "unavailable") {
    return fail("upstream", "We could not check your password right now. Please try again.");
  }

  const admin = createAdminClient();
  const { data: photoPaths, error: dataError } = await admin.rpc("delete_account_data", {
    p_user_id: user.id,
  });
  if (dataError) {
    const mapped = mapDatabaseError(dataError, "account.delete");
    return fail(mapped.code, mapped.message);
  }

  const paths = photoPaths ?? [];
  for (let i = 0; i < paths.length; i += STORAGE_REMOVE_BATCH) {
    const batch = paths.slice(i, i + STORAGE_REMOVE_BATCH);
    const { error } = await admin.storage.from(PROPERTY_PHOTOS_BUCKET).remove(batch);
    if (error) {
      logger.error("account.delete storage_failed", { userId: user.id, count: batch.length });
    }
  }

  const { error: authError } = await admin.auth.admin.deleteUser(user.id, true);
  if (authError) {
    // The profile is already anonymised and inactive, so the account cannot be used; only the
    // sign-in row is left. Logged with the id so it can be finished from the dashboard.
    logger.error("account.delete auth_soft_delete_failed", {
      userId: user.id,
      status: authError.status ?? null,
    });
  }

  logger.info("account.deleted", { userId: user.id, role: user.role, photos: paths.length });
  await endLocalSession("account.delete");
  revalidatePath("/", "layout");
  redirect("/account-deleted");
}
