"use client";

import { useRef } from "react";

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

export type DeletableRole = keyof typeof consequences;

/**
 * A small "Delete account" text link that opens a confirmation dialog (issue #52). Nothing is
 * deleted until the person types DELETE and their current password, which the server checks.
 * A native <dialog> opened with showModal() gives focus trapping, Escape to close and an inert
 * page behind it without extra code.
 */
export function DeleteAccountDialog({ role }: { role: DeletableRole }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { pending, errors, formError, formProps } = useFormAction(deleteAccountAction, {
    schema: deleteAccountSchema,
  });

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialogRef.current?.showModal()}
        className="text-muted hover:text-danger text-sm underline-offset-4 hover:underline"
      >
        Delete account
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="delete-account-title"
        className="rounded-card m-auto w-[calc(100%-2rem)] max-w-lg bg-white p-6 shadow-xl backdrop:bg-black/40"
      >
        <form {...formProps} className="space-y-5">
          <div>
            <h2 id="delete-account-title" className="text-lg font-semibold">
              Delete your account?
            </h2>
            <p className="text-muted mt-1 text-sm">
              This permanently removes your account and personal details from Sasta Room.
            </p>
          </div>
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
            label="Your current password"
            required
            autoComplete="current-password"
            errors={errors?.currentPassword}
          />
          <div className="flex flex-wrap justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={pending}>
              Delete my account
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
