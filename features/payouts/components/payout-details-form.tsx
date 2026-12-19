"use client";

import { Landmark, Smartphone } from "lucide-react";
import { useState } from "react";

import { ActionButton } from "@/components/ui/action-button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InputField } from "@/components/ui/field";
import { useFormAction } from "@/lib/forms/use-form-action";
import { cn } from "@/lib/utils/cn";

import { removePayoutDetailsAction, savePayoutDetailsAction } from "../actions";
import type { PayoutAccount } from "../queries";
import { payoutDetailsSchema } from "../schema";

type Method = "bank_account" | "upi";

const verificationTone = { verified: "success", unverified: "warning", failed: "danger" } as const;

/** What the owner has on file, masked: the full account number never comes back to the browser. */
export function PayoutSummary({ account }: { account: PayoutAccount }) {
  return (
    <div className="border-border space-y-2 rounded-lg border p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">
          {account.method === "upi"
            ? `UPI ID ${account.upi_vpa}`
            : `Bank account XXXXXX${account.bank_account_last4} · IFSC ${account.bank_ifsc}`}
        </p>
        <Badge tone={verificationTone[account.verification_status]}>
          {account.verification_status === "verified"
            ? "Verified"
            : account.verification_status === "failed"
              ? "Check failed"
              : "Not verified yet"}
        </Badge>
      </div>
      <p className="text-muted">
        Account holder: {account.account_holder_name}
        {account.verified_name ? ` · Name at the bank: ${account.verified_name}` : ""}
      </p>
      {account.verification_note ? <p className="text-muted">{account.verification_note}</p> : null}
      <ActionButton
        variant="ghost"
        size="sm"
        action={removePayoutDetailsAction}
        confirmMessage="Remove your payout details? You will need to add them again to receive payouts."
      >
        Remove
      </ActionButton>
    </div>
  );
}

/**
 * `bankAccountsAvailable` is false until the server has its encryption key (PAYOUT_DATA_KEY):
 * the bank option is then shown as unavailable up front instead of failing on submit.
 */
export function PayoutDetailsForm({
  hasExisting,
  bankAccountsAvailable,
}: {
  hasExisting: boolean;
  bankAccountsAvailable: boolean;
}) {
  const [method, setMethod] = useState<Method>("upi");
  const { state, pending, errors, formError, formProps } = useFormAction(savePayoutDetailsAction, {
    schema: payoutDetailsSchema,
    resetOnSuccess: true,
  });

  return (
    <form {...formProps} className="space-y-5" autoComplete="off">
      {state?.ok ? <Alert tone="success">{state.message}</Alert> : null}
      {formError ? <Alert tone="error">{formError}</Alert> : null}

      <fieldset className="space-y-2">
        <legend className="text-ink text-sm font-medium">Where should we send your money?</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              {
                value: "upi",
                label: "UPI ID",
                hint: "Fastest. Checked instantly.",
                Icon: Smartphone,
              },
              {
                value: "bank_account",
                label: "Bank account",
                hint: bankAccountsAvailable
                  ? "Account number and IFSC."
                  : "Not available yet. Please use a UPI ID for now.",
                Icon: Landmark,
              },
            ] as const
          ).map(({ value, label, hint, Icon }) => (
            <label
              key={value}
              className={cn(
                "border-border flex cursor-pointer items-start gap-3 rounded-lg border p-3",
                method === value && "border-primary ring-primary/30 ring-2",
                value === "bank_account" &&
                  !bankAccountsAvailable &&
                  "cursor-not-allowed opacity-60",
              )}
            >
              <input
                type="radio"
                name="method"
                value={value}
                checked={method === value}
                onChange={() => setMethod(value)}
                disabled={value === "bank_account" && !bankAccountsAvailable}
                className="mt-1"
              />
              <span>
                <span className="flex items-center gap-2 font-medium">
                  <Icon className="h-4 w-4" aria-hidden /> {label}
                </span>
                <span className="text-muted block text-xs">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <InputField
        id="accountHolderName"
        label="Account holder name"
        required
        autoComplete="name"
        hint="Exactly as your bank or UPI app shows it."
        errors={errors?.accountHolderName}
      />

      {method === "upi" ? (
        <InputField
          id="upiId"
          label="UPI ID"
          required
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="yourname@okaxis"
          errors={errors?.upiId}
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          <InputField
            id="accountNumber"
            label="Account number"
            required
            inputMode="numeric"
            autoComplete="off"
            maxLength={24}
            errors={errors?.accountNumber}
          />
          <InputField
            id="confirmAccountNumber"
            label="Confirm account number"
            required
            inputMode="numeric"
            autoComplete="off"
            maxLength={24}
            onPaste={(event) => event.preventDefault()}
            hint="Type it again; pasting is turned off here."
            errors={errors?.confirmAccountNumber}
          />
          <InputField
            id="ifsc"
            label="IFSC"
            required
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={11}
            placeholder="HDFC0001234"
            errors={errors?.ifsc}
          />
        </div>
      )}

      <p className="text-muted text-xs">
        We never ask for card details, PINs or OTPs. Your account number is encrypted and only the
        last four digits are shown on this site.
      </p>
      <Button type="submit" loading={pending}>
        {hasExisting ? "Replace payout details" : "Save payout details"}
      </Button>
    </form>
  );
}
