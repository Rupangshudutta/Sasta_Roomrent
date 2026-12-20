import { Card, CardBody, CardHeader } from "@/components/ui/card";
import {
  PayoutDetailsForm,
  PayoutSummary,
} from "@/features/payouts/components/payout-details-form";
import { getMyPayoutAccount } from "@/features/payouts/queries";
import { serverEnv } from "@/lib/config/server-env";

import { getMyPayouts } from "../queries";
import { PayoutHistory } from "./earnings";

/** Payout details plus the payouts already made, for anyone who earns referral rewards. */
export async function ReferralPayoutSection({ userId }: { userId: string }) {
  const [account, payouts] = await Promise.all([getMyPayoutAccount(userId), getMyPayouts()]);
  return (
    <div className="space-y-6">
      {account ? (
        <Card>
          <CardHeader title="Payout details on file" />
          <CardBody>
            <PayoutSummary account={account} />
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <CardHeader
          title={account ? "Change payout details" : "Add payout details"}
          description="Where we send your referral rewards. One UPI ID or one bank account; saving new details replaces the old ones."
        />
        <CardBody>
          <PayoutDetailsForm
            hasExisting={Boolean(account)}
            bankAccountsAvailable={Boolean(serverEnv.PAYOUT_DATA_KEY)}
          />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Payouts received" />
        <CardBody>
          <PayoutHistory payouts={payouts} />
        </CardBody>
      </Card>
    </div>
  );
}
