import type { Metadata } from "next";
import Link from "next/link";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Pagination } from "@/components/ui/pagination";
import { PAGE_SIZE } from "@/features/admin/schema";
import { StatTile } from "@/components/ui/stat-tile";
import { MarkTokenSentForm } from "@/features/payouts/components/mark-token-sent-form";
import { RevealAccountButton } from "@/features/payouts/components/reveal-account-button";
import {
  getAdminPayoutAccounts,
  getPayees,
  getTokenEarnings,
  getTokenTotals,
  isTokenBucket,
  type TokenBucket,
} from "@/features/payouts/queries";
import { isGatewayConfigured } from "@/lib/payments/registry";
import { cn } from "@/lib/utils/cn";
import { formatDateTime, formatInrExact } from "@/lib/utils/format";
import { CheckCircle2, Clock, HandCoins, TriangleAlert } from "lucide-react";

export const metadata: Metadata = { title: "Owner payouts" };

const bucketTabs: ReadonlyArray<{ id: TokenBucket; label: string }> = [
  { id: "due", label: "To send" },
  { id: "on_hold", label: "On hold" },
  { id: "review", label: "Needs a decision" },
  { id: "sent", label: "Sent" },
];
const bucketHelp: Record<TokenBucket, string> = {
  due: "The tenant has moved in. Send the owner the amount to send (the token less commission) by UPI or bank transfer, then record the reference here.",
  on_hold:
    "Paid, but the owner has not marked the tenant as moved in yet. These become due at move-in.",
  review:
    "The booking was cancelled or rejected after the token was paid. Refund the tenant from the gateway's dashboard, or contact the owner.",
  sent: "Recorded payouts. The owner sees each one with its reference.",
};

const tone = { verified: "success", unverified: "warning", failed: "danger" } as const;

export default async function AdminPayoutsPage({ searchParams }: PageProps<"/admin/payouts">) {
  const raw = await searchParams;
  const page = Math.max(1, Number(raw.page) || 1);
  const bucket: TokenBucket = isTokenBucket(raw.tokens) ? raw.tokens : "due";
  const tokenPage = Math.max(1, Number(raw.tPage) || 1);
  const [{ rows, total }, totals, tokens] = await Promise.all([
    getAdminPayoutAccounts(page, PAGE_SIZE),
    getTokenTotals(),
    getTokenEarnings(bucket, tokenPage, PAGE_SIZE),
  ]);
  const payees = await getPayees(tokens.rows.map((t) => t.owner_id));

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Owner payouts</h1>
        <p className="text-muted text-sm">
          Booking tokens collected for owners, and where to send them. Each row shows the token,
          Sasta Room&apos;s commission (the rate in force when the tenant paid, set in Commission)
          and what to send the owner. Payouts are made by hand from Sasta Room&apos;s account;
          showing a full account number is recorded in the audit log. Referral and wallet
          withdrawals are in Wallets.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="To send"
          value={formatInrExact(totals.due.amount)}
          hint={`Commission kept: ${formatInrExact(totals.due.commission)}`}
          Icon={HandCoins}
          tone="warning"
        />
        <StatTile label="On hold" value={formatInrExact(totals.on_hold.amount)} Icon={Clock} />
        <StatTile
          label="Needs a decision"
          value={formatInrExact(totals.review.amount)}
          Icon={TriangleAlert}
          tone="secondary"
        />
        <StatTile
          label="Sent"
          value={formatInrExact(totals.sent.amount)}
          Icon={CheckCircle2}
          tone="success"
        />
      </div>
      <nav className="flex flex-wrap gap-2" aria-label="Booking tokens">
        {bucketTabs.map((tab) => (
          <Link
            key={tab.id}
            href={`/admin/payouts?tokens=${tab.id}`}
            className={cn(
              "rounded-pill border px-3.5 py-1.5 text-sm font-medium",
              bucket === tab.id
                ? "border-primary bg-primary text-white"
                : "border-border hover:border-primary/50 bg-white",
            )}
          >
            {tab.label} ({totals[tab.id].count})
          </Link>
        ))}
      </nav>
      <p className="text-muted text-sm">{bucketHelp[bucket]}</p>
      <div className="rounded-card border-border/60 overflow-x-auto border bg-white">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-surface text-muted text-left text-xs tracking-wide uppercase">
            <tr>
              <th className="px-4 py-3">Owner</th>
              <th className="px-4 py-3">Listing</th>
              <th className="px-4 py-3">Token, commission, to send</th>
              <th className="px-4 py-3">Pay to</th>
              <th className="px-4 py-3">
                {bucket === "sent" ? "Sent" : bucket === "due" ? "Record" : "Booking"}
              </th>
            </tr>
          </thead>
          <tbody className="divide-border/60 divide-y">
            {tokens.rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-muted px-4 py-10 text-center">
                  Nothing here.
                </td>
              </tr>
            ) : (
              tokens.rows.map((t) => {
                const payee = payees.get(t.owner_id);
                const account = payee?.account ?? null;
                return (
                  <tr key={t.payment_id} className="align-top">
                    <td className="px-4 py-3">
                      {payee?.name ?? "—"}
                      <span className="text-muted block text-xs">
                        {payee?.phone ?? payee?.email ?? ""}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {t.property_title ?? t.booking_id}
                      <span className="text-muted block text-xs">
                        Paid {t.paid_at ? formatDateTime(t.paid_at) : "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="block font-semibold">{formatInrExact(t.amount)}</span>
                      <span className="text-muted block text-xs">
                        {formatInrExact(t.gross_amount)} less {t.commission_rate}% (
                        {formatInrExact(t.commission_amount)})
                      </span>
                      {t.payment_status === "refunded" ? (
                        <Badge tone="danger" className="ml-2">
                          refunded later
                        </Badge>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      {bucket === "sent" ? (
                        <span className="font-mono text-xs">
                          {t.destination ?? "Not on file then"}
                        </span>
                      ) : account ? (
                        account.method === "upi" ? (
                          <span className="space-y-1">
                            <span className="block font-mono">{account.upi_vpa}</span>
                            <Badge tone={tone[account.verification_status]}>
                              {account.verification_status}
                            </Badge>
                          </span>
                        ) : (
                          <span className="space-y-1">
                            <RevealAccountButton
                              ownerId={t.owner_id}
                              last4={account.bank_account_last4 ?? "????"}
                            />
                            <span className="text-muted block font-mono text-xs">
                              IFSC {account.bank_ifsc}
                            </span>
                          </span>
                        )
                      ) : (
                        <span className="text-warning">No payout details yet</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {bucket === "due" ? (
                        <MarkTokenSentForm paymentId={t.payment_id} amount={t.amount} />
                      ) : bucket === "sent" ? (
                        <span>
                          {t.sent_at ? formatDateTime(t.sent_at) : "—"}
                          <span className="text-muted block font-mono text-xs">{t.reference}</span>
                          {t.note ? (
                            <span className="text-muted block text-xs">{t.note}</span>
                          ) : null}
                        </span>
                      ) : (
                        <span className="capitalize">{t.booking_status}</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <Pagination
        page={tokenPage}
        pageSize={PAGE_SIZE}
        total={tokens.total}
        makeHref={(p) => `/admin/payouts?tokens=${bucket}&tPage=${p}`}
      />
      <h2 className="pt-4 text-lg font-semibold">Payout details on file</h2>
      {!isGatewayConfigured("paysharp") ? (
        <Alert tone="info">
          Paysharp keys are missing, so new UPI IDs are saved without an automatic check.
        </Alert>
      ) : null}
      <div className="rounded-card border-border/60 overflow-x-auto border bg-white">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-surface text-muted text-left text-xs tracking-wide uppercase">
            <tr>
              <th className="px-4 py-3">Account</th>
              <th className="px-4 py-3">Holder</th>
              <th className="px-4 py-3">Pay to</th>
              <th className="px-4 py-3">Check</th>
              <th className="px-4 py-3">Updated</th>
            </tr>
          </thead>
          <tbody className="divide-border/60 divide-y">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-muted px-4 py-10 text-center">
                  Nobody has added payout details yet.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.owner_id}>
                  <td className="px-4 py-3">
                    {row.owner ? `${row.owner.first_name} ${row.owner.last_name}` : "—"}
                    <span className="text-muted block text-xs">
                      {row.owner?.email ?? row.owner?.phone ?? ""}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {row.account_holder_name}
                    {row.verified_name ? (
                      <span className="text-muted block text-xs">
                        Bank name: {row.verified_name}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    {row.method === "upi" ? (
                      <span className="font-mono">{row.upi_vpa}</span>
                    ) : (
                      <span className="space-y-1">
                        <RevealAccountButton
                          ownerId={row.owner_id}
                          last4={row.bank_account_last4 ?? "????"}
                        />
                        <span className="text-muted block font-mono text-xs">
                          IFSC {row.bank_ifsc}
                        </span>
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={tone[row.verification_status]}>{row.verification_status}</Badge>
                  </td>
                  <td className="px-4 py-3">{formatDateTime(row.updated_at)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        makeHref={(p) => `/admin/payouts?page=${p}`}
      />
    </section>
  );
}
