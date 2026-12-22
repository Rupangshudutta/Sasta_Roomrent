"use server";

import { revalidatePath } from "next/cache";

import { fail, formDataToObject, fromZodError, ok, type ActionResult } from "@/lib/actions/result";
import { getCurrentUser } from "@/lib/auth/session";
import { invalidateSharedCache } from "@/lib/cache/shared-cache";
import { serverEnv } from "@/lib/config/server-env";
import { logger } from "@/lib/logging/logger";
import { validateUpiId } from "@/lib/payments/gateways/paysharp";
import { isGatewayConfigured } from "@/lib/payments/registry";
import { decryptField, encryptField } from "@/lib/payouts/crypto";
import { checkRateLimit, rateLimitedMessage, rateLimitRules } from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { mapDatabaseError } from "@/lib/supabase/errors";
import { PUBLIC_DATA_TAG } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";

import type { Database } from "@/types/database.types";

import {
  defaultCommissionSchema,
  markTokenSentSchema,
  ownerCommissionSchema,
  payoutDetailsSchema,
} from "./schema";

/**
 * Payout details: where Sasta Room sends an owner's booking tokens and anyone's referral
 * rewards (issue #42). Writes use the service role because the account number must be
 * encrypted with a server-only key before it reaches Postgres; the role check here is
 * repeated by a trigger in Postgres (only a live non-admin account can hold a row), and the
 * ciphertext column is never granted to API roles.
 */
const canHoldPayoutDetails = (role: string) =>
  role === "owner" || role === "partner" || role === "tenant";

function revalidatePayoutPages() {
  revalidatePath("/owner/payouts");
  revalidatePath("/partner/payouts");
  revalidatePath("/dashboard/referrals");
  revalidatePath("/admin/payouts");
  revalidatePath("/admin/referrals");
}
type SaveResult = ActionResult<{ method: "bank_account" | "upi"; verified: boolean }>;

const BANK_NOTE = "Our team checks bank details before the first payout.";

export async function savePayoutDetailsAction(
  _prev: SaveResult | undefined,
  formData: FormData,
): Promise<SaveResult> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (!canHoldPayoutDetails(user.role))
    return fail("forbidden", "This account cannot add payout details.");
  if (!(await checkRateLimit(rateLimitRules.payoutDetails, user.id)))
    return fail("rate_limited", rateLimitedMessage);

  const parsed = payoutDetailsSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const input = parsed.data;
  const admin = createAdminClient();

  let row;
  if (input.method === "bank_account") {
    const key = serverEnv.PAYOUT_DATA_KEY;
    if (!key) {
      logger.error("payouts.save missing_key");
      return fail(
        "upstream",
        "Bank details cannot be saved right now. Please try again later or use a UPI ID.",
      );
    }
    row = {
      owner_id: user.id,
      method: input.method,
      account_holder_name: input.accountHolderName,
      bank_account_ciphertext: encryptField(input.accountNumber, key, user.id),
      bank_account_last4: input.accountNumber.slice(-4),
      bank_ifsc: input.ifsc,
      upi_vpa: null,
      verification_status: "unverified" as const,
      verified_name: null,
      verification_note: BANK_NOTE,
      verified_at: null,
    };
  } else {
    // Check the UPI ID with Paysharp when it is configured. A UPI ID that does not exist is
    // refused; an unreachable Paysharp only leaves the ID unverified.
    let verification: {
      status: "verified" | "unverified";
      name: string | null;
      note: string | null;
    } = {
      status: "unverified",
      name: null,
      note: "We could not check this UPI ID yet. Our team will check it before the first payout.",
    };
    if (isGatewayConfigured("paysharp")) {
      try {
        const result = await validateUpiId(input.upiId);
        if (!result.valid)
          return fail("validation", "Please fix the highlighted fields.", {
            upiId: ["This UPI ID was not found. Check it in your UPI app and try again."],
          });
        verification = { status: "verified", name: result.name, note: null };
      } catch (error) {
        logger.warn("payouts.upi_check failed", {
          status: (error as { status?: number }).status ?? null,
        });
      }
    }
    row = {
      owner_id: user.id,
      method: input.method,
      account_holder_name: input.accountHolderName,
      bank_account_ciphertext: null,
      bank_account_last4: null,
      bank_ifsc: null,
      upi_vpa: input.upiId,
      verification_status: verification.status,
      verified_name: verification.name?.slice(0, 200) ?? null,
      verification_note: verification.note,
      verified_at: verification.status === "verified" ? new Date().toISOString() : null,
    };
  }

  const { error } = await admin
    .from("owner_payout_accounts")
    .upsert(row, { onConflict: "owner_id" });
  if (error) {
    logger.error("payouts.save failed", { code: error.code });
    return fail(
      error.code === "42501" ? "forbidden" : "upstream",
      error.code === "42501"
        ? "This account cannot add payout details."
        : "Could not save your payout details. Please try again.",
    );
  }
  await admin.from("audit_log").insert({
    actor_id: user.id,
    action: "payout.save",
    entity: "owner_payout_account",
    entity_id: user.id,
    details: {
      method: row.method,
      last4: row.bank_account_last4,
      verification: row.verification_status,
    },
  });

  revalidatePayoutPages();
  const verified = row.verification_status === "verified";
  return ok(
    { method: row.method, verified },
    verified
      ? `UPI ID verified${row.verified_name ? ` for ${row.verified_name}` : ""}. Payouts will go here.`
      : input.method === "bank_account"
        ? "Bank details saved. Our team checks them before the first payout."
        : "UPI ID saved. Our team will check it before the first payout.",
  );
}

export async function removePayoutDetailsAction(): Promise<ActionResult<undefined>> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (!canHoldPayoutDetails(user.role))
    return fail("forbidden", "This account has no payout details.");
  const admin = createAdminClient();
  const { error } = await admin.from("owner_payout_accounts").delete().eq("owner_id", user.id);
  if (error) return fail("upstream", "Could not remove your payout details. Please try again.");
  await admin.from("audit_log").insert({
    actor_id: user.id,
    action: "payout.remove",
    entity: "owner_payout_account",
    entity_id: user.id,
  });
  revalidatePayoutPages();
  return ok(undefined, "Payout details removed.");
}

/**
 * Admin only: the full account number, for a manual payout. Every reveal is audited with the
 * admin's id, and nothing is cached or logged with the number in it.
 */
export async function revealPayoutAccountNumberAction(
  ownerId: string,
): Promise<ActionResult<{ accountNumber: string }>> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (user.role !== "admin") return fail("forbidden", "Admins only.");
  if (!/^[0-9a-f-]{36}$/i.test(ownerId)) return fail("validation", "Invalid owner.");
  const key = serverEnv.PAYOUT_DATA_KEY;
  if (!key) return fail("upstream", "The payout data key is not configured on the server.");

  const admin = createAdminClient();
  const { data } = await admin
    .from("owner_payout_accounts")
    .select("bank_account_ciphertext")
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (!data?.bank_account_ciphertext) return fail("not_found", "No bank account on file.");

  let accountNumber: string;
  try {
    accountNumber = decryptField(data.bank_account_ciphertext, key, ownerId);
  } catch {
    logger.error("payouts.reveal decrypt_failed", { ownerId });
    return fail(
      "upstream",
      "This account number could not be decrypted. Ask the owner to enter it again.",
    );
  }
  await admin.from("audit_log").insert({
    actor_id: user.id,
    action: "payout.reveal_account",
    entity: "owner_payout_account",
    entity_id: ownerId,
  });
  return ok({ accountNumber });
}

/**
 * Admin: record that a booking token was sent to its owner (issue #61). Runs as the admin under
 * RLS. Postgres (0039) refuses a token that is not paid and due, fills the owner, amount and
 * destination itself, refuses a second record for the same token, and tells the owner.
 */
export async function markTokenSentAction(
  _prev: ActionResult<undefined> | undefined,
  formData: FormData,
): Promise<ActionResult<undefined>> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (user.role !== "admin") return fail("forbidden", "Admins only.");
  const parsed = markTokenSentSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const { paymentId, reference, note } = parsed.data;

  const supabase = await createClient();
  // Only these three columns are granted for insert; the trigger fills booking, owner and amount
  // from the payment, so the generated Insert type (which lists them as required) is bypassed.
  const row = { payment_id: paymentId, reference, note: note ?? null };
  const { error } = await supabase
    .from("owner_token_payouts")
    .insert(row as unknown as Database["public"]["Tables"]["owner_token_payouts"]["Insert"]);
  if (error) {
    if (error.code === "23505") return fail("conflict", "This token is already marked as sent.");
    if (error.code === "P0002") return fail("not_found", "That payment was not found.");
    if (error.code === "22023")
      return fail("validation", "This token is not due yet: the tenant has not moved in.");
    const mapped = mapDatabaseError(error, "payouts.markTokenSent");
    return fail(mapped.code, mapped.message);
  }
  await createAdminClient().from("audit_log").insert({
    actor_id: user.id,
    action: "payout.token_sent",
    entity: "payments",
    entity_id: paymentId,
    details: { reference },
  });
  revalidatePath("/admin/payouts");
  revalidatePath("/owner/payouts");
  return ok(undefined, "Marked as sent. The owner has been told.");
}

/**
 * Admin: set or remove one owner's commission (issue #61). An empty rate removes the owner's
 * own rate, so the platform default applies again. Tokens already paid keep the rate they were
 * paid at (Postgres fixes it per token), so this only affects tokens paid from now on.
 */
export async function setOwnerCommissionAction(
  _prev: ActionResult<{ rate: number | null }> | undefined,
  formData: FormData,
): Promise<ActionResult<{ rate: number | null }>> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (user.role !== "admin") return fail("forbidden", "Admins only.");
  const parsed = ownerCommissionSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const { ownerId, rate, note } = parsed.data;

  const supabase = await createClient();
  const { error } =
    rate === null
      ? await supabase.from("owner_commission_rates").delete().eq("owner_id", ownerId)
      : await supabase
          .from("owner_commission_rates")
          .upsert({ owner_id: ownerId, rate, note: note ?? null }, { onConflict: "owner_id" });
  if (error) {
    if (error.code === "22023") return fail("validation", "Only owner accounts have a commission.");
    const mapped = mapDatabaseError(error, "payouts.setOwnerCommission");
    return fail(mapped.code, mapped.message);
  }
  await createAdminClient()
    .from("audit_log")
    .insert({
      actor_id: user.id,
      action: "commission.owner",
      entity: "profiles",
      entity_id: ownerId,
      details: { rate, note: note ?? null },
    });
  revalidatePath("/admin/commissions");
  revalidatePath("/admin/listings", "layout");
  revalidatePath("/owner/payouts");
  return ok(
    { rate },
    rate === null
      ? "Removed. This owner is back on the default rate."
      : `Saved. Tokens paid from now on keep ${rate}% for Sasta Room.`,
  );
}

/** Admin: the default commission for owners without their own rate (platform_settings). */
export async function setDefaultCommissionAction(
  _prev: ActionResult<{ rate: number }> | undefined,
  formData: FormData,
): Promise<ActionResult<{ rate: number }>> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (user.role !== "admin") return fail("forbidden", "Admins only.");
  const parsed = defaultCommissionSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const { rate } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("platform_settings")
    .update({ commission_rate: rate })
    .eq("id", 1)
    .select("commission_rate");
  if (error || !data?.length) {
    logger.error("payouts.setDefaultCommission failed", { code: error?.code ?? "no_row" });
    return fail("upstream", "Could not save the default rate. Please try again.");
  }
  await createAdminClient().from("audit_log").insert({
    actor_id: user.id,
    action: "commission.default",
    entity: "platform_settings",
    entity_id: "1",
    details: { rate },
  });
  invalidateSharedCache(PUBLIC_DATA_TAG);
  revalidatePath("/admin/commissions");
  revalidatePath("/admin/listings", "layout");
  revalidatePath("/owner/payouts");
  return ok(
    { rate },
    `Saved. Owners without their own rate now pay ${rate}% on tokens paid from now on.`,
  );
}
