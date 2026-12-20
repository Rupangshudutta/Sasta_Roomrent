"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputField } from "@/components/ui/field";
import { useFormAction } from "@/lib/forms/use-form-action";

import { recordPayoutAction, saveReferralSettingsAction } from "../actions";
import { referralSettingsSchema } from "../schema";

export function ReferralSettingsForm({
  rewardAmount,
  minPayout,
}: {
  rewardAmount: number;
  minPayout: number;
}) {
  const { state, pending, errors, formError, formProps } = useFormAction(
    saveReferralSettingsAction,
    { schema: referralSettingsSchema },
  );
  return (
    <form {...formProps} className="space-y-4">
      {state?.ok ? <Alert tone="success">{state.message}</Alert> : null}
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <InputField
          id="rewardAmount"
          label="Reward per referred owner (₹)"
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          required
          defaultValue={rewardAmount}
          hint="Earned when the owner's first listing is approved. 0 turns rewards off."
          errors={errors?.rewardAmount}
        />
        <InputField
          id="minPayout"
          label="Minimum payout (₹)"
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          required
          defaultValue={minPayout}
          hint="Approved rewards are paid once they add up to this."
          errors={errors?.minPayout}
        />
      </div>
      <Button type="submit" loading={pending}>
        Save settings
      </Button>
    </form>
  );
}

/** Asks for the UTR of a transfer the admin already made, then marks the rewards paid. */
export function RecordPayoutForm({
  recipientId,
  disabled,
}: {
  recipientId: string;
  disabled: boolean;
}) {
  const [state, formAction, pending] = useActionState(recordPayoutAction, undefined);
  if (state?.ok) {
    return (
      <p role="status" className="text-success text-xs">
        {state.message}
      </p>
    );
  }
  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="recipientId" value={recipientId} />
      <div className="flex gap-2">
        <input
          name="reference"
          required
          minLength={3}
          maxLength={60}
          aria-label="Payment reference (UTR)"
          placeholder="UTR / reference"
          disabled={disabled}
          className="rounded-card-sm border-border h-9 w-40 border px-2 text-sm"
        />
        <Button type="submit" size="sm" loading={pending} disabled={disabled}>
          Record payout
        </Button>
      </div>
      {state && !state.ok ? (
        <p role="alert" className="text-danger text-xs">
          {state.fieldErrors?.reference?.[0] ?? state.message}
        </p>
      ) : null}
    </form>
  );
}
