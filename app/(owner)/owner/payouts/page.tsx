import type { Metadata } from "next";

import { Card, CardBody, CardHeader } from "@/components/ui/card";
import {
  PayoutDetailsForm,
  PayoutSummary,
} from "@/features/payouts/components/payout-details-form";
import { getMyPayoutAccount } from "@/features/payouts/queries";
import { getCurrentUser } from "@/lib/auth/session";
import { serverEnv } from "@/lib/config/server-env";

export const metadata: Metadata = { title: "Payout details" };

export default async function OwnerPayoutsPage() {
  const user = await getCurrentUser();
  if (!user) return null;
  const account = await getMyPayoutAccount(user.id);

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Payout details</h1>
        <p className="text-muted text-sm">
          Where Sasta Room sends the booking tokens tenants pay for your listings.
        </p>
      </div>
      {account ? (
        <Card>
          <CardHeader title="On file" />
          <CardBody>
            <PayoutSummary account={account} />
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <CardHeader
          title={account ? "Change payout details" : "Add payout details"}
          description="One UPI ID or one bank account. Saving new details replaces the old ones."
        />
        <CardBody>
          <PayoutDetailsForm
            hasExisting={Boolean(account)}
            bankAccountsAvailable={Boolean(serverEnv.PAYOUT_DATA_KEY)}
          />
        </CardBody>
      </Card>
    </section>
  );
}
