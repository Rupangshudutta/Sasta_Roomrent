import type { Metadata } from "next";

import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import {
  PayoutDetailsForm,
  PayoutSummary,
} from "@/features/payouts/components/payout-details-form";
import {
  getMyCommissionRate,
  getMyPayoutAccount,
  getTokenEarnings,
  getTokenTotals,
  type TokenBucket,
} from "@/features/payouts/queries";
import { getCurrentUser } from "@/lib/auth/session";
import { serverEnv } from "@/lib/config/server-env";
import { formatDateTime, formatInrExact } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Payouts" };

const PAGE_SIZE = 10;
const bucketLabel: Record<TokenBucket, string> = {
  due: "Being sent",
  on_hold: "After move-in",
  review: "Under review",
  sent: "Sent",
};
const bucketTone = {
  due: "warning",
  on_hold: "info",
  review: "danger",
  sent: "success",
} as const;

export default async function OwnerPayoutsPage({ searchParams }: PageProps<"/owner/payouts">) {
  const user = await getCurrentUser();
  if (!user) return null;
  const raw = await searchParams;
  const page = Math.max(1, Number(raw.page) || 1);
  const [account, totals, earnings, rate] = await Promise.all([
    getMyPayoutAccount(user.id),
    getTokenTotals(),
    getTokenEarnings("all", page, PAGE_SIZE),
    getMyCommissionRate(user.id),
  ]);
  const owed = totals.due.amount + totals.on_hold.amount;

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Payouts</h1>
        <p className="text-muted text-sm">
          Tenants pay the booking token to Sasta Room. Once you mark the tenant as moved in, we send
          you the token less Sasta Room&apos;s commission
          {rate !== null ? ` (now ${rate}%)` : ""}, to the UPI ID or bank account below. Each token
          keeps the rate in force when the tenant paid it.
        </p>
      </div>

      <Card>
        <CardHeader
          title="Booking tokens"
          description={
            owed > 0
              ? `${formatInrExact(owed)} on its way to you. ${formatInrExact(totals.sent.amount)} sent so far.`
              : `${formatInrExact(totals.sent.amount)} sent so far.`
          }
        />
        <CardBody>
          {earnings.rows.length === 0 ? (
            <p className="text-muted text-sm">
              No booking tokens yet. They show here once a tenant pays one.
            </p>
          ) : (
            <ul className="divide-border/60 divide-y text-sm">
              {earnings.rows.map((e) => (
                <li
                  key={e.payment_id}
                  className="flex flex-wrap items-start justify-between gap-2 py-3"
                >
                  <span>
                    <span className="block font-medium">{e.property_title ?? "Your listing"}</span>
                    <span className="text-muted block text-xs">
                      {e.bucket === "sent" && e.sent_at
                        ? `Sent ${formatDateTime(e.sent_at)} · ref ${e.reference}${e.destination ? ` · to ${e.destination}` : ""}`
                        : e.bucket === "on_hold"
                          ? "Mark the tenant as moved in on the booking to get this sent."
                          : e.bucket === "due"
                            ? "Our team is sending this to you."
                            : "The booking was closed after the token was paid. Our team will contact you."}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block font-semibold">{formatInrExact(e.amount)}</span>
                    <span className="text-muted block text-xs">
                      {formatInrExact(e.gross_amount)} less {e.commission_rate}%
                    </span>
                    <Badge tone={bucketTone[e.bucket]}>{bucketLabel[e.bucket]}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={earnings.total}
            makeHref={(p) => `/owner/payouts?page=${p}`}
          />
        </CardBody>
      </Card>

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
