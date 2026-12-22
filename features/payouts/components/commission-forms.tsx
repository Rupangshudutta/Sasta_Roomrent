"use client";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputField } from "@/components/ui/field";
import { useFormAction } from "@/lib/forms/use-form-action";

import { setDefaultCommissionAction, setOwnerCommissionAction } from "../actions";
import { defaultCommissionSchema, ownerCommissionSchema } from "../schema";

/** Admin: the default commission for every owner without their own rate. */
export function DefaultCommissionForm({ rate }: { rate: number }) {
  const { state, pending, formError, errors, formProps } = useFormAction(
    setDefaultCommissionAction,
    { schema: defaultCommissionSchema },
  );
  return (
    <form {...formProps} className="flex flex-wrap items-end gap-3">
      <InputField
        id="default-rate"
        name="rate"
        label="Default commission (%)"
        type="number"
        min={0}
        max={99.99}
        step="0.01"
        inputMode="decimal"
        defaultValue={rate}
        required
        errors={errors?.rate}
        className="w-48"
      />
      <Button type="submit" size="sm" loading={pending}>
        Save default
      </Button>
      {state?.ok ? <Alert tone="success">{state.message}</Alert> : null}
      {formError ? <Alert tone="error">{formError}</Alert> : null}
    </form>
  );
}

/**
 * Admin: one owner's rate. Leave the field empty to go back to the default. Only tokens paid
 * after saving use the new rate; tokens already paid keep theirs.
 */
export function OwnerCommissionForm({
  ownerId,
  customRate,
  note,
}: {
  ownerId: string;
  customRate: number | null;
  note: string | null;
}) {
  const { state, pending, formError, errors, formProps } = useFormAction(setOwnerCommissionAction, {
    schema: ownerCommissionSchema,
  });
  return (
    <form {...formProps} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="ownerId" value={ownerId} />
      <InputField
        id={`rate-${ownerId}`}
        name="rate"
        label="Own rate (%)"
        type="number"
        min={0}
        max={99.99}
        step="0.01"
        inputMode="decimal"
        placeholder="Default"
        defaultValue={customRate ?? ""}
        errors={errors?.rate}
        className="w-32"
      />
      <InputField
        id={`note-${ownerId}`}
        name="note"
        label="Note (optional)"
        maxLength={300}
        defaultValue={note ?? ""}
        autoComplete="off"
        errors={errors?.note}
        className="w-48"
      />
      <Button type="submit" size="sm" variant="outline" loading={pending}>
        Save
      </Button>
      {state?.ok ? <p className="text-success w-full text-xs">{state.message}</p> : null}
      {formError ? <p className="text-danger w-full text-xs">{formError}</p> : null}
    </form>
  );
}
