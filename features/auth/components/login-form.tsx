"use client";

import Link from "next/link";
import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputField } from "@/components/ui/field";
import { PasswordField } from "@/components/ui/password-field";
import { useFormAction } from "@/lib/forms/use-form-action";

import { loginAction } from "../actions";
import { loginSchema } from "../schema";
import { ResendConfirmationForm } from "./resend-confirmation-form";

export function LoginForm({
  next,
  notice,
  linkError,
}: {
  next?: string;
  notice?: string;
  linkError?: string;
}) {
  const { state, pending, errors, formError, formProps } = useFormAction(loginAction, {
    schema: loginSchema,
  });
  // Kept so a sign-in refused as "email not confirmed" can resend the link to the same address.
  const [email, setEmail] = useState("");
  const unconfirmed = state?.ok === false && state.code === "email_not_confirmed";

  return (
    <div className="space-y-5">
      <form {...formProps} className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold">Sign In</h1>
          <p className="text-muted mt-1 text-sm">Welcome back. Enter your details to continue.</p>
        </div>

        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {linkError && !formError ? <Alert tone="error">{linkError}</Alert> : null}
        {formError ? <Alert tone="error">{formError}</Alert> : null}

        <input type="hidden" name="next" value={next ?? ""} />
        <InputField
          id="email"
          label="Email address"
          type="email"
          inputMode="email"
          required
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(event) => setEmail(event.target.value)}
          errors={errors?.email}
        />
        <div className="space-y-1.5">
          <PasswordField
            id="password"
            label="Password"
            required
            autoComplete="current-password"
            errors={errors?.password}
          />
          <div className="text-right">
            <Link
              href="/forgot-password"
              className="text-primary text-xs font-medium hover:underline"
            >
              Forgot password?
            </Link>
          </div>
        </div>

        <Button type="submit" fullWidth loading={pending}>
          Sign in
        </Button>

        <p className="text-muted text-center text-sm">
          New to Sasta Room?{" "}
          <Link href="/register" className="text-primary font-medium hover:underline">
            Create an account
          </Link>
        </p>
      </form>
      {/* A separate form: forms cannot be nested. */}
      {/* Autofill can skip onChange; then the form asks for the address itself. */}
      {unconfirmed ? <ResendConfirmationForm email={email.trim() || undefined} /> : null}
      {linkError && !unconfirmed ? <ResendConfirmationForm /> : null}
    </div>
  );
}
