import type { Metadata } from "next";

import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PayoutHistory } from "@/features/referrals/components/earnings";
import { ReferralOverview } from "@/features/referrals/components/referral-overview";
import { getMyPayouts } from "@/features/referrals/queries";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Refer & earn" };

export default async function TenantReferralsPage() {
  const user = await getCurrentUser();
  if (!user) return null;
  const payouts = await getMyPayouts();
  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Refer &amp; earn</h1>
        <p className="text-muted text-sm">
          Know someone who rents out rooms? Invite them to list on Sasta Room with your code.
        </p>
      </div>
      <ReferralOverview userId={user.id} role={user.role} />
      {payouts.length > 0 ? (
        <Card>
          <CardHeader title="Earlier payouts" />
          <CardBody>
            <PayoutHistory payouts={payouts} />
          </CardBody>
        </Card>
      ) : null}
    </section>
  );
}
