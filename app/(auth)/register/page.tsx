import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthShell } from "@/features/auth/components/auth-shell";
import { RegisterForm } from "@/features/auth/components/register-form";
import { normalizeReferralCode, REFERRAL_CODE_PATTERN } from "@/features/auth/schema";
import { getCurrentUser, homePathForRole } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Create account" };

const bullets = [
  "Find PGs, shared rooms, single rooms and flats",
  "Owners list for free and get verified tenants",
  "Refer an owner and earn when their first listing goes live",
  "Admin-reviewed listings, no fake photos",
  "Pay nothing to brokers, ever",
] as const;

export default async function RegisterPage({ searchParams }: PageProps<"/register">) {
  const params = await searchParams;
  const user = await getCurrentUser();
  if (user) redirect(homePathForRole(user.role));

  const initialRole =
    params.role === "owner" ? "owner" : params.role === "partner" ? "partner" : "tenant";
  // Share links carry the code (?ref=SR-XXXXXX). Only a well-formed code is shown, so the link
  // cannot put arbitrary text into the form.
  const ref = typeof params.ref === "string" ? normalizeReferralCode(params.ref.slice(0, 20)) : "";
  const initialReferralCode = REFERRAL_CODE_PATTERN.test(ref) ? ref : "";

  return (
    <AuthShell heading="Join Our Community!" bullets={bullets}>
      <RegisterForm initialRole={initialRole} initialReferralCode={initialReferralCode} />
    </AuthShell>
  );
}
