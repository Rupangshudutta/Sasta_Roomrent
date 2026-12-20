import type { Route } from "next";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ChangePasswordForm } from "@/features/profile/components/profile-forms";
import { requireRole } from "@/lib/auth/require-role";
import type { UserRole } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Change password" };

/** Where "Back" goes: each role's profile page. Admins have none, so they go to their overview. */
const backPath: Record<UserRole, Route> = {
  tenant: "/dashboard/profile",
  owner: "/owner/profile",
  partner: "/partner/profile",
  admin: "/admin",
};

/**
 * One change-password page for every role (issue #52), reached from the profile page. The
 * current password is checked on the server before the new one is saved.
 */
export default async function ChangePasswordPage() {
  const user = await requireRole(["tenant", "owner", "partner", "admin"], "/change-password");
  return (
    <DashboardShell user={user}>
      <section className="mx-auto w-full max-w-xl space-y-6">
        <div className="space-y-2">
          <Link
            href={backPath[user.role]}
            className="text-muted hover:text-ink inline-flex items-center gap-1 text-sm"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back to {user.role === "admin" ? "overview" : "profile"}
          </Link>
          <h1 className="text-2xl font-bold">Change password</h1>
          <p className="text-muted text-sm">
            Enter your current password, then choose a new one. Other devices will need to sign in
            again.
          </p>
        </div>
        <Card>
          <CardHeader title="Password" />
          <CardBody>
            <ChangePasswordForm />
          </CardBody>
        </Card>
      </section>
    </DashboardShell>
  );
}
