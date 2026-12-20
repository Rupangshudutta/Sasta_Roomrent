"use client";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputField } from "@/components/ui/field";
import { useFormAction } from "@/lib/forms/use-form-action";

import { saveReferralSettingsAction } from "../actions";
import { referralSettingsSchema } from "../schema";

export function ReferralSettingsForm({ rewardAmount }: { rewardAmount: number }) {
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
      </div>
      <Button type="submit" loading={pending}>
        Save settings
      </Button>
    </form>
  );
}
