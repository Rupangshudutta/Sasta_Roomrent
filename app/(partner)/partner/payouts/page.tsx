import type { Metadata } from "next";

import { ReferralPayoutSection } from "@/features/referrals/components/payout-section";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Payouts" };

export default async function PartnerPayoutsPage() {
  const user = await getCurrentUser();
  if (!user) return null;
  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Payouts</h1>
        <p className="text-muted text-sm">
          Approved rewards are paid by UPI or bank transfer once they reach the payout minimum.
        </p>
      </div>
      <ReferralPayoutSection userId={user.id} />
    </section>
  );
}
