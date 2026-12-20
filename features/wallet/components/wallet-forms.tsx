"use client";

import { useActionState, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputField, TextareaField } from "@/components/ui/field";
import { useFormAction } from "@/lib/forms/use-form-action";
import { formatInr } from "@/lib/utils/format";

import {
  adjustWalletAction,
  requestWithdrawalAction,
  reviewWithdrawalAction,
  saveWalletSettingsAction,
  setWalletFrozenAction,
} from "../actions";
import { adminAdjustSchema, walletSettingsSchema, withdrawSchema } from "../schema";

/** Owners and partners: ask for a payout of part or all of the balance. */
export function WithdrawForm({
  min,
  max,
  defaultAmount,
}: {
  min: number;
  max: number;
  defaultAmount: number;
}) {
  const { state, pending, errors, formError, formProps } = useFormAction(requestWithdrawalAction, {
    schema: withdrawSchema,
  });
  if (state?.ok) return <Alert tone="success">{state.message}</Alert>;
  return (
    <form {...formProps} className="space-y-3">
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <InputField
        id="amount"
        label="Amount (₹)"
        type="number"
        min={min}
        max={max}
        step="0.01"
        inputMode="decimal"
        required
        defaultValue={defaultAmount}
        hint={`Between ${formatInr(min)} and ${formatInr(max)}. It leaves your wallet now and reaches you by hand within a few working days.`}
        errors={errors?.amount}
      />
      <Button type="submit" loading={pending}>
        Request withdrawal
      </Button>
    </form>
  );
}

/** Admin: record the UTR of a transfer already sent, or reject with a reason. */
export function WithdrawalReviewForm({ withdrawalId }: { withdrawalId: string }) {
  const [state, formAction, pending] = useActionState(reviewWithdrawalAction, undefined);
  if (state?.ok) {
    return (
      <p role="status" className="text-success text-xs">
        {state.message}
      </p>
    );
  }
  const refId = `ref-${withdrawalId}`;
  const noteId = `note-${withdrawalId}`;
  return (
    <form action={formAction} className="flex w-full max-w-sm flex-col gap-2">
      <input type="hidden" name="withdrawalId" value={withdrawalId} />
      <label className="text-xs font-medium" htmlFor={refId}>
        Payment reference (UTR), after you send it
      </label>
      <input
        id={refId}
        name="reference"
        maxLength={60}
        placeholder="UTR / reference"
        className="rounded-card-sm border-border h-9 border px-2 text-sm"
      />
      <label className="text-xs font-medium" htmlFor={noteId}>
        Note (needed to reject; sent to the person)
      </label>
      <textarea
        id={noteId}
        name="note"
        rows={2}
        maxLength={300}
        className="rounded-card-sm border-border border px-2 py-1.5 text-sm"
      />
      {state && !state.ok ? (
        <p role="alert" className="text-danger text-xs">
          {state.fieldErrors?.reference?.[0] ?? state.fieldErrors?.note?.[0] ?? state.message}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="submit" name="decision" value="paid" size="sm" disabled={pending}>
          Mark paid
        </Button>
        <Button
          type="submit"
          name="decision"
          value="reject"
          size="sm"
          variant="danger"
          disabled={pending}
        >
          Reject
        </Button>
      </div>
    </form>
  );
}

/** Admin: add or take money by hand. The reason is shown to the person and audited. */
export function AdjustWalletForm({ userId }: { userId: string }) {
  const { state, pending, errors, formError, formProps } = useFormAction(adjustWalletAction, {
    schema: adminAdjustSchema,
    resetOnSuccess: true,
  });
  return (
    <form {...formProps} className="space-y-3">
      {state?.ok ? <Alert tone="success">{state.message}</Alert> : null}
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <input type="hidden" name="userId" value={userId} />
      <fieldset className="flex gap-4 text-sm">
        <legend className="sr-only">Add or take</legend>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="direction"
            value="credit"
            defaultChecked
            className="accent-primary"
          />
          Add money
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="direction" value="debit" className="accent-primary" />
          Take money
        </label>
      </fieldset>
      <InputField
        id="amount"
        label="Amount (₹)"
        type="number"
        min={0.01}
        step="0.01"
        inputMode="decimal"
        required
        errors={errors?.amount}
      />
      <TextareaField
        id="reason"
        label="Reason (the person sees it)"
        rows={2}
        maxLength={300}
        required
        errors={errors?.reason}
      />
      <Button type="submit" loading={pending}>
        Save
      </Button>
    </form>
  );
}

export function FreezeWalletForm({ userId, frozen }: { userId: string; frozen: boolean }) {
  const [state, formAction, pending] = useActionState(setWalletFrozenAction, undefined);
  return (
    <form action={formAction} className="space-y-3">
      {state?.ok ? <Alert tone="success">{state.message}</Alert> : null}
      {state && !state.ok ? (
        <Alert tone="error">{state.fieldErrors?.reason?.[0] ?? state.message}</Alert>
      ) : null}
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="frozen" value={frozen ? "false" : "true"} />
      {frozen ? null : (
        <TextareaField
          id="freeze-reason"
          name="reason"
          label="Reason for putting it on hold"
          rows={2}
          maxLength={300}
          required
        />
      )}
      <Button type="submit" variant={frozen ? "outline" : "danger"} loading={pending}>
        {frozen ? "Release the wallet" : "Put on hold"}
      </Button>
    </form>
  );
}

export function WalletSettingsForm({
  enabled,
  seekerCap,
  ownerCap,
  ownerMin,
  partnerMin,
  tokenAmount,
}: {
  enabled: boolean;
  seekerCap: number;
  ownerCap: number;
  ownerMin: number;
  partnerMin: number;
  tokenAmount: number;
}) {
  const { state, pending, errors, formError, formProps } = useFormAction(saveWalletSettingsAction, {
    schema: walletSettingsSchema,
  });
  const [on, setOn] = useState(enabled);
  return (
    <form {...formProps} className="space-y-4">
      {state?.ok ? <Alert tone="success">{state.message}</Alert> : null}
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="enabled"
          value="on"
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
          className="accent-primary mt-0.5 h-5 w-5 shrink-0"
        />
        <span>
          Wallet payments and withdrawals are on
          <span className="text-muted block text-xs">
            When off, nobody can spend or withdraw. Approved rewards still go into wallets.
          </span>
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <InputField
          id="seekerCap"
          label="Room seeker: most per booking (₹)"
          type="number"
          min={0}
          max={Math.max(tokenAmount - 1, 0)}
          step="0.01"
          inputMode="decimal"
          required
          defaultValue={seekerCap}
          hint={`Must stay below the ${formatInr(tokenAmount)} booking token, so UPI always pays a part.`}
          errors={errors?.seekerCap}
        />
        <InputField
          id="partnerMin"
          label="Partner: smallest withdrawal (₹)"
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          required
          defaultValue={partnerMin}
          hint="Partners can withdraw their whole balance from this amount."
          errors={errors?.partnerMin}
        />
        <InputField
          id="ownerMin"
          label="Owner: smallest withdrawal (₹)"
          type="number"
          min={1}
          step="0.01"
          inputMode="decimal"
          required
          defaultValue={ownerMin}
          errors={errors?.ownerMin}
        />
        <InputField
          id="ownerCap"
          label="Owner: most per withdrawal (₹)"
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          required
          defaultValue={ownerCap}
          errors={errors?.ownerCap}
        />
      </div>
      <Button type="submit" loading={pending}>
        Save wallet settings
      </Button>
    </form>
  );
}
