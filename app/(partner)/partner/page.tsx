import { ClipboardList } from "lucide-react";
import type { Metadata } from "next";

import { ButtonLink } from "@/components/ui/button";
import { PartnerStatusAlert } from "@/features/referrals/components/partner-status";
import { ReferralOverview } from "@/features/referrals/components/referral-overview";
import { getMyPartnerProfile } from "@/features/referrals/queries";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Partner dashboard" };

export default async function PartnerDashboardPage() {
  const user = await getCurrentUser();
  if (!user) return null;
  const partner = await getMyPartnerProfile(user.id);

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Welcome, {user.firstName}</h1>
          <p className="text-muted text-sm">
            Meet room owners, help them list on Sasta Room, and earn for every owner who goes live.
          </p>
        </div>
        {partner?.status === "approved" ? (
          <ButtonLink href="/partner/leads">
            <ClipboardList className="h-4 w-4" aria-hidden /> Add an owner lead
          </ButtonLink>
        ) : null}
      </div>
      <PartnerStatusAlert partner={partner} />
      <ReferralOverview userId={user.id} role={user.role} />
    </section>
  );
}
