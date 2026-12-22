import { z } from "zod";

/**
 * Payout details an owner can give: a bank account (number + IFSC) or a UPI ID.
 * Card details are deliberately not accepted: payouts to cards are not a thing we need, and
 * storing card numbers would bring the site under PCI DSS.
 */
const holderName = z
  .string()
  .trim()
  .min(2, "Enter the name exactly as on the bank account.")
  .max(100, "Name is too long.")
  .regex(/^[A-Za-z][A-Za-z .'-]*$/, "Use letters, spaces, dots and hyphens only.");

/** Indian bank account numbers are 9 to 18 digits. Spaces are dropped before checking. */
const accountNumber = z
  .string()
  .transform((v) => v.replace(/\s+/g, ""))
  .pipe(z.string().regex(/^\d{9,18}$/, "Enter a 9 to 18 digit account number."));

/** IFSC: 4 letters (bank), a 0, then 6 letters or digits (branch). */
export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
/** UPI ID: handle@provider. The same pattern is enforced by a check constraint in 0031. */
export const UPI_PATTERN = /^[a-z0-9._-]{2,200}@[a-z][a-z0-9]{1,63}$/;

export const payoutDetailsSchema = z.discriminatedUnion("method", [
  z
    .object({
      method: z.literal("bank_account"),
      accountHolderName: holderName,
      accountNumber,
      confirmAccountNumber: z.string().transform((v) => v.replace(/\s+/g, "")),
      ifsc: z
        .string()
        .trim()
        .transform((v) => v.toUpperCase())
        .pipe(
          z
            .string()
            .regex(IFSC_PATTERN, "Enter a valid 11-character IFSC, for example HDFC0001234."),
        ),
    })
    .refine((v) => v.accountNumber === v.confirmAccountNumber, {
      path: ["confirmAccountNumber"],
      message: "The two account numbers do not match.",
    }),
  z.object({
    method: z.literal("upi"),
    accountHolderName: holderName,
    upiId: z
      .string()
      .trim()
      .transform((v) => v.toLowerCase())
      .pipe(z.string().regex(UPI_PATTERN, "Enter a UPI ID like name@okaxis.")),
  }),
]);
export type PayoutDetailsInput = z.infer<typeof payoutDetailsSchema>;

/** Admin records that a booking token was sent to its owner (issue #61). */
export const markTokenSentSchema = z.object({
  paymentId: z.uuid(),
  reference: z
    .string()
    .trim()
    .min(4, "Enter the UPI or bank reference (UTR) of the transfer.")
    .max(64, "Reference is too long."),
  note: z
    .string()
    .trim()
    .max(300, "Keep the note under 300 characters.")
    .optional()
    .transform((v) => v || undefined),
});

/** A commission percentage: 0 to 99.99, at most two decimals. */
const percentage = z.coerce
  .number({ error: "Enter a percentage, for example 10." })
  .min(0, "The rate cannot be below 0%.")
  .lt(100, "The rate must be below 100%, or the owner gets nothing.")
  .refine((v) => Math.round(v * 100) === v * 100, "Use at most two decimals.");

/** Admin sets one owner's commission. An empty rate removes it, so the default applies again. */
export const ownerCommissionSchema = z.object({
  ownerId: z.uuid(),
  rate: z.preprocess(
    (v) => (v === undefined || (typeof v === "string" && v.trim() === "") ? null : v),
    percentage.nullable(),
  ),
  note: z
    .string()
    .trim()
    .max(300, "Keep the note under 300 characters.")
    .optional()
    .transform((v) => v || undefined),
});

/** Admin sets the platform default commission (owners without their own rate). */
export const defaultCommissionSchema = z.object({ rate: percentage });
