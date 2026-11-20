"use client";

import { Loader2, LogOut } from "lucide-react";
import { createPortal, useFormStatus } from "react-dom";

import { LogoMark } from "@/components/brand/logo-mark";
import { Button, type ButtonProps } from "@/components/ui/button";

import { signOutAction } from "../actions";

type SignOutButtonProps = {
  label?: string;
  /** Classes for the wrapping <form> (e.g. flex-1 in the mobile menu). */
  formClassName?: string;
  /** Classes for the label text (e.g. "hidden sm:inline" to show only the icon on phones). */
  labelClassName?: string;
  showIcon?: boolean;
} & Pick<ButtonProps, "variant" | "size" | "className" | "fullWidth">;

/**
 * Sign-out control used everywhere a user can log out. The round trip (Supabase
 * sign-out + re-rendering the home page) takes a moment on the Worker, so the
 * button reacts instantly: it disables itself (no double submits), shows a
 * spinner, and a full-screen overlay fades in until the redirect lands.
 * Without JS it still works as a plain form POST.
 */
export function SignOutButton({ formClassName, ...props }: SignOutButtonProps) {
  return (
    <form action={signOutAction} className={formClassName}>
      <SignOutSubmit {...props} />
    </form>
  );
}

function SignOutSubmit({
  label = "Logout",
  labelClassName,
  showIcon = false,
  ...buttonProps
}: Omit<SignOutButtonProps, "formClassName">) {
  // `pending` stays true through the redirect navigation, so the overlay covers
  // the old (signed-in) page until the signed-out home page renders.
  const { pending } = useFormStatus();

  return (
    <>
      <Button
        type="submit"
        loading={pending}
        aria-label={pending ? "Signing out" : label}
        {...buttonProps}
      >
        {showIcon && !pending ? <LogOut className="h-4 w-4" aria-hidden /> : null}
        <span className={labelClassName}>{pending ? "Signing out…" : label}</span>
      </Button>
      {pending ? createPortal(<SigningOutOverlay />, document.body) : null}
    </>
  );
}

function SigningOutOverlay() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="motion-safe:animate-fade-in fixed inset-0 z-[100] flex items-center justify-center bg-white/75 backdrop-blur-sm"
    >
      <div className="motion-safe:animate-pop-in rounded-card text-ink flex flex-col items-center gap-3 bg-white px-8 py-6 shadow-xl">
        <LogoMark className="h-12 w-12" />
        <p className="flex items-center gap-2 text-sm font-medium">
          <Loader2 className="text-primary h-4 w-4 animate-spin" aria-hidden />
          Signing you out…
        </p>
      </div>
    </div>
  );
}
