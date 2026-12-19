"use client";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputField } from "@/components/ui/field";
import { useFormAction } from "@/lib/forms/use-form-action";

import { resendConfirmationAction } from "../actions";
import { resendConfirmationSchema } from "../schema";

/**
 * "Send the confirmation email again". With a known `email` (just signed up, or a sign-in that
 * was refused as unconfirmed) it is a single button; without one (an expired link) it asks for
 * the address. The reply never says whether the address has an account.
 */
export function ResendConfirmationForm({ email }: { email?: string }) {
  const { state, pending, errors, formError, formProps } = useFormAction(resendConfirmationAction, {
    schema: resendConfirmationSchema,
  });

  return (
    <form {...formProps} className="space-y-3" aria-label="Resend confirmation email">
      {state?.ok ? (
        <Alert tone="success">
          If an account at <strong>{state.data.email}</strong> is waiting to be confirmed, a new
          link is on its way. Check your spam or promotions folder too.
        </Alert>
      ) : null}
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      {email ? (
        <input type="hidden" name="email" value={email} />
      ) : (
        <InputField
          id="resend-email"
          name="email"
          label="Email you signed up with"
          type="email"
          inputMode="email"
          required
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          errors={errors?.email}
        />
      )}
      <Button type="submit" variant="outline" fullWidth loading={pending}>
        Resend confirmation email
      </Button>
    </form>
  );
}
