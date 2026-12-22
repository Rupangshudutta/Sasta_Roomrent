"use client";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputField } from "@/components/ui/field";
import { useFormAction } from "@/lib/forms/use-form-action";
import { formatInrExact } from "@/lib/utils/format";

import { markTokenSentAction } from "../actions";
import { markTokenSentSchema } from "../schema";

/**
 * Admin: after sending the owner their booking token by UPI or bank transfer, record the
 * transfer's reference here. The database checks the token is due and not already recorded.
 */
export function MarkTokenSentForm({ paymentId, amount }: { paymentId: string; amount: number }) {
  const { state, pending, formError, errors, formProps } = useFormAction(markTokenSentAction, {
    schema: markTokenSentSchema,
  });
  if (state?.ok) return <p className="text-success text-sm font-medium">{state.message}</p>;

  return (
    <form {...formProps} className="space-y-2">
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <input type="hidden" name="paymentId" value={paymentId} />
      <InputField
        id={`reference-${paymentId}`}
        name="reference"
        label="UPI or bank reference (UTR)"
        maxLength={64}
        autoComplete="off"
        required
        errors={errors?.reference}
      />
      <InputField
        id={`note-${paymentId}`}
        name="note"
        label="Note (optional)"
        maxLength={300}
        autoComplete="off"
        errors={errors?.note}
      />
      <Button type="submit" size="sm" loading={pending}>
        Mark {formatInrExact(amount)} as sent
      </Button>
    </form>
  );
}
