import type { Metadata, Route } from "next";
import { z } from "zod";

import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PayoutHistory } from "@/features/referrals/components/earnings";
import { getMyPayouts } from "@/features/referrals/queries";
import {
  PayoutDetailsForm,
  PayoutSummary,
} from "@/features/payouts/components/payout-details-form";
import { getMyPayoutAccount } from "@/features/payouts/queries";
import { WalletSection } from "@/features/wallet/components/wallet-section";
import { getCurrentUser } from "@/lib/auth/session";
import { serverEnv } from "@/lib/config/server-env";

export const metadata: Metadata = { title: "Wallet" };

const pageSchema = z.coerce.number().int().min(1).catch(1);

/** Wallet, withdrawals and the payout details withdrawals are sent to (issue #46). */
export default async function PartnerPayoutsPage({ searchParams }: PageProps<"/partner/payouts">) {
  const user = await getCurrentUser();
  if (!user) return null;
  const page = pageSchema.parse((await searchParams).page);
  const [account, payouts] = await Promise.all([getMyPayoutAccount(user.id), getMyPayouts()]);
  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Wallet</h1>
        <p className="text-muted text-sm">
          Approved rewards land in your wallet. Withdraw them to your UPI ID or bank account.
        </p>
      </div>
      <WalletSection
        userId={user.id}
        role={user.role}
        page={page}
        makeHref={(p) => `/partner/payouts?page=${p}` as Route}
      />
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
          description="Where we send your withdrawals. One UPI ID or one bank account; saving new details replaces the old ones."
        />
        <CardBody>
          <PayoutDetailsForm
            hasExisting={Boolean(account)}
            bankAccountsAvailable={Boolean(serverEnv.PAYOUT_DATA_KEY)}
          />
        </CardBody>
      </Card>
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
