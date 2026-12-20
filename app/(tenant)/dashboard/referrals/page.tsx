import type { Metadata } from "next";

import { ReferralOverview } from "@/features/referrals/components/referral-overview";
import { ReferralPayoutSection } from "@/features/referrals/components/payout-section";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Refer & earn" };

export default async function TenantReferralsPage() {
  const user = await getCurrentUser();
  if (!user) return null;
  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Refer &amp; earn</h1>
        <p className="text-muted text-sm">
          Know someone who rents out rooms? Invite them to list on Sasta Room with your code.
        </p>
      </div>
      <ReferralOverview userId={user.id} />
      <ReferralPayoutSection userId={user.id} />
    </section>
  );
}
