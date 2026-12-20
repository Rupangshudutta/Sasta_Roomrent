"use server";

import { revalidatePath } from "next/cache";

import { fail, formDataToObject, fromZodError, ok, type ActionResult } from "@/lib/actions/result";
import { getCurrentUser } from "@/lib/auth/session";
import { invalidateSharedCache } from "@/lib/cache/shared-cache";
import { logger } from "@/lib/logging/logger";
import { checkRateLimit, rateLimitRules } from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { mapDatabaseError } from "@/lib/supabase/errors";
import { PUBLIC_DATA_TAG } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";

import {
  leadDecisionSchema,
  leadSchema,
  partnerDecisionSchema,
  recordPayoutSchema,
  referralSettingsSchema,
  rewardDecisionSchema,
} from "./schema";

/**
 * Referral Server Actions (issue #42). Partners add leads under RLS; the database trigger
 * (0034) decides who may add one and for which number. Admin decisions go through SECURITY
 * DEFINER RPCs that re-check is_admin(), write the audit log and notify the person, so this
 * file only validates input and turns database errors into messages.
 */

type Result = ActionResult<undefined>;

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user)
    return { user: null, error: fail<undefined>("unauthenticated", "Please sign in again.") };
  if (user.role !== "admin")
    return { user: null, error: fail<undefined>("forbidden", "Admins only.") };
  return { user, error: null };
}

export async function addLeadAction(
  _prev: Result | undefined,
  formData: FormData,
): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (user.role !== "partner")
    return fail("forbidden", "Only listing partners can add owner leads.");

  const parsed = leadSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  if (!(await checkRateLimit(rateLimitRules.referralLead, user.id)))
    return fail("rate_limited", "You have added a lot of leads today. Please try again tomorrow.");
  const input = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.from("referral_leads").insert({
    partner_id: user.id,
    owner_name: input.ownerName,
    owner_phone: input.ownerPhone,
    area: input.area || null,
    notes: input.notes || null,
  });
  if (error) {
    if (error.code === "23505")
      return fail("conflict", "Another partner has already added this owner.", {
        ownerPhone: ["Another partner has already added this number."],
      });
    const mapped = mapDatabaseError(error, "referrals.addLead");
    if (mapped.code === "validation")
      return fail("validation", mapped.message, { ownerPhone: [mapped.message] });
    if (mapped.code === "forbidden")
      return fail(
        "forbidden",
        "Your partner account needs our team's approval before you add leads.",
      );
    return fail(mapped.code, mapped.message);
  }
  revalidatePath("/partner/leads");
  revalidatePath("/partner");
  revalidatePath("/admin/referrals");
  return ok(undefined, "Lead added. Ask the owner to sign up with your code.");
}

export async function reviewPartnerAction(
  _prev: Result | undefined,
  formData: FormData,
): Promise<Result> {
  const { user, error: authError } = await requireAdmin();
  if (!user) return authError;
  const parsed = partnerDecisionSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc("review_partner", {
    p_user_id: parsed.data.userId,
    p_status: parsed.data.status,
    p_note: parsed.data.note || undefined,
  });
  if (error) {
    if (error.code === "P0002") return fail("not_found", "That partner account was not found.");
    const mapped = mapDatabaseError(error, "referrals.reviewPartner");
    return fail(mapped.code, mapped.message);
  }
  revalidatePath("/admin/partners");
  const labels = { approved: "approved", rejected: "not approved", suspended: "paused" } as const;
  return ok(undefined, `Partner ${labels[parsed.data.status]}. They have been told.`);
}

export async function reviewRewardAction(
  _prev: Result | undefined,
  formData: FormData,
): Promise<Result> {
  const { user, error: authError } = await requireAdmin();
  if (!user) return authError;
  const parsed = rewardDecisionSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc("review_referral_reward", {
    p_reward_id: parsed.data.rewardId,
    p_approve: parsed.data.decision === "approve",
    p_note: parsed.data.note || undefined,
  });
  if (error) {
    if (error.code === "P0002") return fail("not_found", "That reward was not found.");
    const mapped = mapDatabaseError(error, "referrals.reviewReward");
    return fail(mapped.code, mapped.message);
  }
  revalidatePath("/admin/referrals");
  return ok(
    undefined,
    parsed.data.decision === "approve" ? "Reward approved." : "Reward rejected.",
  );
}

export async function updateLeadAction(
  _prev: Result | undefined,
  formData: FormData,
): Promise<Result> {
  const { user, error: authError } = await requireAdmin();
  if (!user) return authError;
  const parsed = leadDecisionSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_referral_lead", {
    p_lead_id: parsed.data.leadId,
    p_status: parsed.data.status,
    p_note: parsed.data.note || undefined,
  });
  if (error) {
    if (error.code === "P0002")
      return fail("not_found", "That lead was not found, or the owner has already joined.");
    const mapped = mapDatabaseError(error, "referrals.updateLead");
    return fail(mapped.code, mapped.message);
  }
  revalidatePath("/admin/referrals");
  return ok(
    undefined,
    parsed.data.status === "contacted" ? "Lead marked as contacted." : "Lead rejected.",
  );
}

/** Records a payout the admin has already sent by UPI or bank transfer. */
export async function recordPayoutAction(
  _prev: Result | undefined,
  formData: FormData,
): Promise<Result> {
  const { user, error: authError } = await requireAdmin();
  if (!user) return authError;
  const parsed = recordPayoutSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_referral_payout", {
    p_recipient_id: parsed.data.recipientId,
    p_reference: parsed.data.reference,
  });
  if (error) {
    const mapped = mapDatabaseError(error, "referrals.recordPayout");
    return fail(mapped.code, mapped.message);
  }
  revalidatePath("/admin/referrals");
  return ok(undefined, "Payout recorded. The person has been told.");
}

export async function saveReferralSettingsAction(
  _prev: Result | undefined,
  formData: FormData,
): Promise<Result> {
  const { user, error: authError } = await requireAdmin();
  if (!user) return authError;
  const parsed = referralSettingsSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const { rewardAmount, minPayout } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("platform_settings")
    .update({ referral_reward_amount: rewardAmount, referral_min_payout: minPayout })
    .eq("id", 1)
    .select("id");
  if (error || !data?.length) {
    logger.error("referrals.settings failed", { code: error?.code ?? "no_row" });
    return fail("upstream", "Could not save the referral settings. Please try again.");
  }
  await createAdminClient()
    .from("audit_log")
    .insert({
      actor_id: user.id,
      action: "referral.settings",
      entity: "platform_settings",
      entity_id: "1",
      details: { reward_amount: rewardAmount, min_payout: minPayout },
    });
  invalidateSharedCache(PUBLIC_DATA_TAG);
  revalidatePath("/admin/referrals");
  return ok(
    undefined,
    "Saved. New rewards use the new amount; rewards already earned keep theirs.",
  );
}
