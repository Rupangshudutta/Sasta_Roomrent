import { z } from "zod";

/**
 * Validation for the wallet (issue #46). The database (0036) enforces the same rules and the
 * ones a form cannot know (the balance, the caps for this person's role, one open withdrawal).
 */

const optionalText = (max: number, message: string) =>
  z.string().trim().max(max, message).optional().or(z.literal(""));

// Rupees with at most two decimals, like the numeric(10,2) columns.
const rupees = (min: number, max: number) =>
  z.coerce
    .number({ message: "Enter an amount in rupees" })
    .min(min, `At least ${min}`)
    .max(max, `At most ${max}`)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use at most two decimals");

export const withdrawSchema = z.object({ amount: rupees(1, 1000000) });

export const cancelWithdrawalSchema = z.object({ withdrawalId: z.uuid() });

export const reviewWithdrawalSchema = z
  .object({
    withdrawalId: z.uuid(),
    decision: z.enum(["paid", "reject"]),
    reference: z
      .string()
      .trim()
      .max(60, "Keep the reference under 60 characters")
      .regex(/^[A-Za-z0-9 ./_-]*$/, "Use letters, numbers, spaces and - / . _ only")
      .optional()
      .or(z.literal("")),
    note: optionalText(300, "Keep the note under 300 characters"),
  })
  .refine((v) => v.decision !== "paid" || (v.reference && v.reference.length >= 3), {
    path: ["reference"],
    message: "Enter the payment reference (UTR) after you send the money",
  })
  .refine((v) => v.decision !== "reject" || (v.note && v.note.length >= 5), {
    path: ["note"],
    message: "Give a reason for rejecting (at least 5 characters)",
  });

export const adminAdjustSchema = z.object({
  userId: z.uuid(),
  direction: z.enum(["credit", "debit"]),
  amount: rupees(0.01, 100000),
  reason: z
    .string()
    .trim()
    .min(5, "Give a reason (the person sees it)")
    .max(300, "Keep the reason under 300 characters"),
});

export const freezeSchema = z
  .object({
    userId: z.uuid(),
    frozen: z.enum(["true", "false"]).transform((v) => v === "true"),
    reason: optionalText(300, "Keep the reason under 300 characters"),
  })
  .refine((v) => !v.frozen || (v.reason && v.reason.length >= 5), {
    path: ["reason"],
    message: "Give a reason for putting the wallet on hold",
  });

const settingRupees = (max: number) =>
  z.coerce
    .number({ message: "Enter an amount in rupees" })
    .min(0, "Cannot be negative")
    .max(max, `At most ${max}`)
    .transform((v) => Math.round(v * 100) / 100);

export const walletSettingsSchema = z
  .object({
    enabled: z
      .enum(["on", "off"])
      .optional()
      .transform((v) => v === "on"),
    seekerCap: settingRupees(100000),
    ownerCap: settingRupees(100000),
    ownerMin: settingRupees(100000).refine((v) => v >= 1, "At least 1"),
    partnerMin: settingRupees(1000000),
  })
  .refine((v) => v.ownerMin <= v.ownerCap, {
    path: ["ownerMin"],
    message: "Must not be more than the owner's most per withdrawal",
  });

export const withdrawalStatusFilterSchema = z.object({
  status: z.enum(["requested", "paid", "rejected", "cancelled", "all"]).catch("requested"),
  page: z.coerce.number().int().min(1).catch(1),
});

export const walletListFilterSchema = z.object({
  q: z.string().trim().max(100).catch(""),
  page: z.coerce.number().int().min(1).catch(1),
});

export const entryKindLabels = {
  reward: "Referral reward",
  reward_reversal: "Reward taken back",
  booking_spend: "Used on a booking token",
  booking_release: "Back from an unfinished payment",
  booking_return: "Back from a cancelled booking",
  withdrawal: "Withdrawal",
  withdrawal_reversal: "Withdrawal returned",
  admin_credit: "Added by Sasta Room",
  admin_debit: "Taken by Sasta Room",
  account_closed: "Account closed",
} as const;

export const withdrawalStatusLabels = {
  requested: "Waiting to be paid",
  paid: "Paid",
  rejected: "Not approved",
  cancelled: "Cancelled",
} as const;

/**
 * How much wallet money a room seeker would use on a token: their balance, up to the cap,
 * and always leaving a UPI part (the database checks the same).
 */
export function walletUseForToken(input: {
  balance: number;
  cap: number;
  tokenAmount: number;
  enabled: boolean;
  frozen: boolean;
}): number {
  const { balance, cap, tokenAmount, enabled, frozen } = input;
  if (!enabled || frozen || tokenAmount <= 0) return 0;
  const most = Math.min(balance, cap, tokenAmount - 1);
  return most > 0 ? Math.floor(most * 100) / 100 : 0;
}

/** The withdrawal limits for a role, from platform settings. Room seekers cannot withdraw. */
export function withdrawLimits(
  role: "tenant" | "owner" | "partner" | "admin",
  settings: { ownerMin: number; ownerCap: number; partnerMin: number },
  balance: number,
): { min: number; max: number } | null {
  if (role === "owner")
    return { min: settings.ownerMin, max: Math.min(settings.ownerCap, balance) };
  if (role === "partner") return { min: settings.partnerMin, max: balance };
  return null;
}
