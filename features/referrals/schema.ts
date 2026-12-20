import { z } from "zod";

import { indianPhoneSchema } from "@/features/auth/schema";

/**
 * Validation for the referral program (issue #42). The database (0034) enforces the same rules
 * and the ones a form cannot know (who may add leads, one reward per owner).
 */

const optionalText = (max: number, message: string) =>
  z.string().trim().max(max, message).optional().or(z.literal(""));

export const leadSchema = z.object({
  ownerName: z
    .string()
    .trim()
    .min(2, "Enter the owner's name")
    .max(100, "Too long")
    .regex(/^[\p{L}][\p{L}\s.'-]*$/u, "Use letters only"),
  ownerPhone: indianPhoneSchema,
  area: optionalText(150, "Keep the area under 150 characters"),
  notes: optionalText(1000, "Keep the notes under 1000 characters"),
});
export type LeadInput = z.infer<typeof leadSchema>;

export const partnerDecisionSchema = z
  .object({
    userId: z.uuid(),
    status: z.enum(["approved", "rejected", "suspended"]),
    note: optionalText(300, "Keep the note under 300 characters"),
  })
  .refine((v) => v.status === "approved" || (v.note && v.note.length >= 5), {
    path: ["note"],
    message: "Tell the partner why (at least 5 characters)",
  });

export const rewardDecisionSchema = z
  .object({
    rewardId: z.uuid(),
    decision: z.enum(["approve", "reject"]),
    note: optionalText(300, "Keep the note under 300 characters"),
  })
  .refine((v) => v.decision === "approve" || (v.note && v.note.length >= 5), {
    path: ["note"],
    message: "Give a reason for rejecting (at least 5 characters)",
  });

export const leadDecisionSchema = z.object({
  leadId: z.uuid(),
  status: z.enum(["contacted", "rejected"]),
  note: optionalText(300, "Keep the note under 300 characters"),
});

// Two decimals, like the numeric(10,2) columns.
const rupees = (max: number) =>
  z.coerce
    .number({ message: "Enter an amount in rupees" })
    .min(0, "Cannot be negative")
    .max(max, `At most ${max}`)
    .transform((v) => Math.round(v * 100) / 100);

// The partner withdrawal minimum (referral_min_payout) is set with the wallet settings (0036).
export const referralSettingsSchema = z.object({
  rewardAmount: rupees(100000),
});

export const rewardStatusFilterSchema = z.object({
  status: z.enum(["pending", "approved", "rejected", "paid", "all"]).catch("pending"),
  page: z.coerce.number().int().min(1).catch(1),
});

export const partnerStatusFilterSchema = z.object({
  status: z.enum(["pending", "approved", "rejected", "suspended", "all"]).catch("pending"),
  page: z.coerce.number().int().min(1).catch(1),
});

export const leadStatusFilterSchema = z.object({
  status: z.enum(["submitted", "contacted", "joined", "rejected", "all"]).catch("submitted"),
  page: z.coerce.number().int().min(1).catch(1),
});

export const rewardStatusLabels = {
  pending: "Waiting for review",
  approved: "Added to wallet",
  rejected: "Not approved",
  paid: "Paid",
} as const;

export const partnerStatusLabels = {
  pending: "Waiting for approval",
  approved: "Approved",
  rejected: "Not approved",
  suspended: "Paused",
} as const;

export const leadStatusLabels = {
  submitted: "Submitted",
  contacted: "Contacted by our team",
  joined: "Joined",
  rejected: "Not accepted",
} as const;

/** The link a person shares: sign-up with their code filled in. */
export function referralLink(siteUrl: string, code: string, role: "owner" | "tenant" = "owner") {
  const url = new URL("/register", siteUrl);
  url.searchParams.set("role", role);
  url.searchParams.set("ref", code);
  return url.toString();
}
