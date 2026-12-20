import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PayoutHistory } from "@/features/referrals/components/earnings";
import { ReferralOverview } from "@/features/referrals/components/referral-overview";
import { getMyPayouts } from "@/features/referrals/queries";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Refer & earn" };

export default async function OwnerReferralsPage() {
  const user = await getCurrentUser();
  if (!user) return null;
  const payouts = await getMyPayouts();
  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Refer &amp; earn</h1>
        <p className="text-muted text-sm">
          Invite other owners to list on Sasta Room. Rewards go to the payout details on your{" "}
          <Link href="/owner/payouts" className="text-primary hover:underline">
            Payouts
          </Link>{" "}
          page.
        </p>
      </div>
      <ReferralOverview userId={user.id} />
      <Card>
        <CardHeader title="Referral payouts received" />
        <CardBody>
          <PayoutHistory payouts={payouts} />
        </CardBody>
      </Card>
    </section>
  );
}
