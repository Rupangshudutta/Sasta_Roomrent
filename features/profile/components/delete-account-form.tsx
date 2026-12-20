"use client";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputField } from "@/components/ui/field";
import { PasswordField } from "@/components/ui/password-field";
import { useFormAction } from "@/lib/forms/use-form-action";

import { deleteAccountAction } from "../actions";
import { DELETE_ACCOUNT_CONFIRMATION, deleteAccountSchema } from "../schema";

/** What deletion does, in the words of each role. Kept next to the form so both stay in sync. */
const consequences = {
  tenant: [
    "Your name, phone number and email are removed.",
    "Your open booking requests are cancelled and your reviews and saved listings are deleted.",
    "Past bookings and payments stay in the owner's records, shown as “Deleted user”.",
  ],
  owner: [
    "Your name, phone number, email and business details are removed.",
    "Listings that were never booked are deleted. Listings with past bookings are hidden for good.",
    "All listing photos are deleted and open requests are declined.",
    "Past bookings and payments stay in tenants' records, shown as “Deleted user”.",
  ],
  partner: [
    "Your name, phone number, email and payout details are removed.",
    "Your owner leads are deleted and your referral code stops working.",
    "Rewards not paid yet are cancelled. Payouts already made stay in our records.",
  ],
} as const;

export function DeleteAccountForm({ role }: { role: keyof typeof consequences }) {
  const { pending, errors, formError, formProps } = useFormAction(deleteAccountAction, {
    schema: deleteAccountSchema,
  });
  return (
    <form {...formProps} className="space-y-5">
      <ul className="text-muted list-disc space-y-1 pl-5 text-sm">
        {consequences[role].map((line) => (
          <li key={line}>{line}</li>
        ))}
        <li>This cannot be undone. You can sign up again later with the same email.</li>
      </ul>
      <p className="text-muted text-sm">
        If you have an accepted or active booking, finish or cancel it first.
      </p>
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <div className="grid gap-5 sm:grid-cols-2">
        <InputField
          id="confirmation"
          label={`Type ${DELETE_ACCOUNT_CONFIRMATION} to confirm`}
          required
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          errors={errors?.confirmation}
        />
        <PasswordField
          id="currentPassword"
          label="Your password"
          required
          autoComplete="current-password"
          errors={errors?.currentPassword}
        />
      </div>
      <Button type="submit" variant="danger" loading={pending}>
        Delete my account
      </Button>
    </form>
  );
}
