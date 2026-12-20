"use server";

import { revalidatePath } from "next/cache";

import { fail, formDataToObject, fromZodError, ok, type ActionResult } from "@/lib/actions/result";
import { getCurrentUser } from "@/lib/auth/session";
import { invalidateSharedCache } from "@/lib/cache/shared-cache";
import { logger } from "@/lib/logging/logger";
import { checkRateLimit, rateLimitedMessage, rateLimitRules } from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { mapDatabaseError } from "@/lib/supabase/errors";
import { PUBLIC_DATA_TAG } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";

import {
  adminAdjustSchema,
  cancelWithdrawalSchema,
  freezeSchema,
  reviewWithdrawalSchema,
  walletSettingsSchema,
  withdrawSchema,
} from "./schema";

/**
 * Wallet Server Actions (issue #46). Every money rule (balance, caps, one open withdrawal,
 * who may do what) lives in the SECURITY DEFINER RPCs of migration 0036, which run as the
 * signed-in user and re-check them under a row lock. This file only validates input, calls
 * them and turns their errors into messages.
 */

type Result = ActionResult<undefined>;

function revalidateWallet() {
  revalidatePath("/dashboard/wallet");
  revalidatePath("/owner/wallet");
  revalidatePath("/partner/payouts");
  revalidatePath("/admin/wallets", "layout");
}

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user)
    return { user: null, error: fail<undefined>("unauthenticated", "Please sign in again.") };
  if (user.role !== "admin")
    return { user: null, error: fail<undefined>("forbidden", "Admins only.") };
  return { user, error: null };
}

export async function requestWithdrawalAction(
  _prev: Result | undefined,
  formData: FormData,
): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (user.role !== "owner" && user.role !== "partner")
    return fail("forbidden", "Room seekers use their wallet on a booking token.");
  const parsed = withdrawSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  if (!(await checkRateLimit(rateLimitRules.walletWithdraw, user.id)))
    return fail("rate_limited", rateLimitedMessage);

  const supabase = await createClient();
  const { error } = await supabase.rpc("request_wallet_withdrawal", {
    p_amount: parsed.data.amount,
  });
  if (error) {
    const mapped = mapDatabaseError(error, "wallet.requestWithdrawal");
    if (mapped.code === "validation")
      return fail("validation", mapped.message, { amount: [mapped.message] });
    return fail(mapped.code, mapped.message);
  }
  revalidateWallet();
  return ok(
    undefined,
    "Withdrawal requested. Our team sends it by hand and you get a message with the reference.",
  );
}

/** The person cancels their own open withdrawal; bound to its id on the wallet page. */
export async function cancelWithdrawalAction(withdrawalId: string): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  const parsed = cancelWithdrawalSchema.safeParse({ withdrawalId });
  if (!parsed.success) return fromZodError(parsed.error);
  if (!(await checkRateLimit(rateLimitRules.walletWithdraw, user.id)))
    return fail("rate_limited", rateLimitedMessage);

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_wallet_withdrawal", {
    p_withdrawal_id: parsed.data.withdrawalId,
  });
  if (error) {
    if (error.code === "P0002") return fail("not_found", "That withdrawal was not found.");
    const mapped = mapDatabaseError(error, "wallet.cancelWithdrawal");
    return fail(mapped.code, mapped.message);
  }
  revalidateWallet();
  return ok(undefined, "Withdrawal cancelled. The money is back in your wallet.");
}

export async function reviewWithdrawalAction(
  _prev: Result | undefined,
  formData: FormData,
): Promise<Result> {
  const { user, error: authError } = await requireAdmin();
  if (!user) return authError;
  const parsed = reviewWithdrawalSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const { withdrawalId, decision, reference, note } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("review_wallet_withdrawal", {
    p_withdrawal_id: withdrawalId,
    p_paid: decision === "paid",
    p_reference: reference || undefined,
    p_note: note || undefined,
  });
  if (error) {
    if (error.code === "P0002") return fail("not_found", "That withdrawal was not found.");
    const mapped = mapDatabaseError(error, "wallet.reviewWithdrawal");
    return fail(mapped.code, mapped.message);
  }
  revalidateWallet();
  return ok(
    undefined,
    decision === "paid"
      ? "Marked as paid. The person has been told."
      : "Rejected. The money is back in their wallet.",
  );
}

export async function adjustWalletAction(
  _prev: Result | undefined,
  formData: FormData,
): Promise<Result> {
  const { user, error: authError } = await requireAdmin();
  if (!user) return authError;
  const parsed = adminAdjustSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const { userId, direction, amount, reason } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_wallet_adjust", {
    p_user_id: userId,
    p_amount: direction === "credit" ? amount : -amount,
    p_reason: reason,
  });
  if (error) {
    if (error.code === "P0002") return fail("not_found", "That person was not found.");
    const mapped = mapDatabaseError(error, "wallet.adjust");
    if (mapped.code === "validation")
      return fail("validation", mapped.message, { amount: [mapped.message] });
    return fail(mapped.code, mapped.message);
  }
  revalidateWallet();
  return ok(undefined, direction === "credit" ? "Money added." : "Money taken.");
}

export async function setWalletFrozenAction(
  _prev: Result | undefined,
  formData: FormData,
): Promise<Result> {
  const { user, error: authError } = await requireAdmin();
  if (!user) return authError;
  const parsed = freezeSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_wallet_frozen", {
    p_user_id: parsed.data.userId,
    p_frozen: parsed.data.frozen,
    p_reason: parsed.data.reason || undefined,
  });
  if (error) {
    if (error.code === "P0002") return fail("not_found", "That person was not found.");
    const mapped = mapDatabaseError(error, "wallet.freeze");
    return fail(mapped.code, mapped.message);
  }
  revalidateWallet();
  return ok(
    undefined,
    parsed.data.frozen
      ? "Wallet on hold. They cannot spend or withdraw until you release it."
      : "Wallet released.",
  );
}

export async function saveWalletSettingsAction(
  _prev: Result | undefined,
  formData: FormData,
): Promise<Result> {
  const { user, error: authError } = await requireAdmin();
  if (!user) return authError;
  const parsed = walletSettingsSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const { enabled, seekerCap, ownerCap, ownerMin, partnerMin } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("platform_settings")
    .update({
      wallet_enabled: enabled,
      wallet_seeker_spend_cap: seekerCap,
      wallet_owner_withdraw_cap: ownerCap,
      wallet_owner_min_withdraw: ownerMin,
      referral_min_payout: partnerMin,
    })
    .eq("id", 1)
    .select("id");
  if (error?.code === "23514")
    return fail("validation", "The room seeker's most per booking must be below the token.", {
      seekerCap: ["Must be below the booking token amount"],
    });
  if (error || !data?.length) {
    logger.error("wallet.settings failed", { code: error?.code ?? "no_row" });
    return fail("upstream", "Could not save the wallet settings. Please try again.");
  }
  await createAdminClient()
    .from("audit_log")
    .insert({
      actor_id: user.id,
      action: "wallet.settings",
      entity: "platform_settings",
      entity_id: "1",
      details: {
        enabled,
        seeker_cap: seekerCap,
        owner_cap: ownerCap,
        owner_min: ownerMin,
        partner_min: partnerMin,
      },
    });
  invalidateSharedCache(PUBLIC_DATA_TAG);
  revalidateWallet();
  return ok(undefined, "Wallet settings saved.");
}
