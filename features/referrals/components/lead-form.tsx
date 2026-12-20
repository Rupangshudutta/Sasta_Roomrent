"use client";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputField, TextareaField } from "@/components/ui/field";
import { useFormAction } from "@/lib/forms/use-form-action";

import { addLeadAction } from "../actions";
import { leadSchema } from "../schema";

/** A partner's note about an owner they met. The owner's own sign-up is what earns the reward. */
export function LeadForm() {
  const { state, pending, errors, formError, formProps } = useFormAction(addLeadAction, {
    schema: leadSchema,
    resetOnSuccess: true,
  });

  return (
    <form {...formProps} className="space-y-4">
      {state?.ok ? <Alert tone="success">{state.message}</Alert> : null}
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <InputField
          id="ownerName"
          label="Owner's name"
          required
          autoCapitalize="words"
          errors={errors?.ownerName}
        />
        <InputField
          id="ownerPhone"
          label="Owner's mobile number"
          type="tel"
          required
          inputMode="tel"
          placeholder="98765 43210"
          errors={errors?.ownerPhone}
        />
      </div>
      <InputField
        id="area"
        label="Area / address of the room"
        autoCapitalize="words"
        placeholder="e.g. Near Madhapur metro, Hyderabad"
        errors={errors?.area}
      />
      <TextareaField
        id="notes"
        label="Notes for our team"
        rows={3}
        maxLength={1000}
        placeholder="e.g. 3 single rooms, available from January, owner prefers calls after 6 PM"
        errors={errors?.notes}
      />
      <Button type="submit" loading={pending}>
        Add lead
      </Button>
    </form>
  );
}
