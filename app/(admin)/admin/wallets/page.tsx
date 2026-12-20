import { Clock, Lock, Send, WalletMinimal } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { StatTile } from "@/components/ui/stat-tile";
import { PAGE_SIZE } from "@/features/admin/schema";
import { getPlatformSettings } from "@/features/catalog/queries";
import { StatusTabs } from "@/features/referrals/components/status-tabs";
import {
  WalletSettingsForm,
  WithdrawalReviewForm,
} from "@/features/wallet/components/wallet-forms";
import {
  getAdminWalletTotals,
  getAdminWallets,
  getAdminWithdrawals,
} from "@/features/wallet/queries";
import {
  walletListFilterSchema,
  withdrawalStatusFilterSchema,
  withdrawalStatusLabels,
} from "@/features/wallet/schema";
import { formatDateTime, formatInr } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Wallets" };

const withdrawalTabs = [
  { value: "requested", label: "To pay" },
  { value: "paid", label: "Paid" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
] as const;
const withdrawalTone = {
  requested: "warning",
  paid: "success",
  rejected: "danger",
  cancelled: "neutral",
} as const;
const roleLabel = { tenant: "room seeker", owner: "owner", partner: "partner", admin: "admin" };
const name = (p: { first_name: string; last_name: string } | null) =>
  p ? `${p.first_name} ${p.last_name}`.trim() : "—";

export default async function AdminWalletsPage({ searchParams }: PageProps<"/admin/wallets">) {
  const raw = await searchParams;
  const wf = withdrawalStatusFilterSchema.parse({ status: raw.withdrawals, page: raw.wPage });
  const lf = walletListFilterSchema.parse({ q: raw.q, page: raw.page });
  const [settings, totals, withdrawals, wallets] = await Promise.all([
    getPlatformSettings(),
    getAdminWalletTotals(),
    getAdminWithdrawals(wf.status, wf.page, PAGE_SIZE),
    getAdminWallets(lf.q, lf.page, PAGE_SIZE),
  ]);

  const href = (next: Partial<Record<"withdrawals" | "wPage" | "q" | "page", string>>) => {
    const params = new URLSearchParams({
      withdrawals: wf.status,
      ...(wf.page > 1 ? { wPage: String(wf.page) } : {}),
      ...(lf.q ? { q: lf.q } : {}),
      ...(lf.page > 1 ? { page: String(lf.page) } : {}),
      ...next,
    });
    return `/admin/wallets?${params.toString()}` as Route;
  };

  return (
    <section className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Wallets</h1>
        <p className="text-muted text-sm">
          Approved referral rewards land in wallets. Room seekers spend up to{" "}
          {formatInr(settings.wallet_seeker_spend_cap)} per booking token; owners and partners ask
          for withdrawals, which you send by hand and then record here with the UTR.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Money in wallets"
          value={formatInr(totals.totalBalance)}
          Icon={WalletMinimal}
          hint={`${totals.walletsWithBalance} wallet${totals.walletsWithBalance === 1 ? "" : "s"} with a balance`}
        />
        <StatTile
          label="Withdrawals to pay"
          value={formatInr(totals.openWithdrawalAmount)}
          Icon={Clock}
          tone="warning"
          hint={`${totals.openWithdrawals} waiting`}
        />
        <StatTile
          label="Withdrawn so far"
          value={formatInr(totals.paidWithdrawalAmount)}
          Icon={Send}
          tone="success"
        />
        <StatTile
          label="Used on booking tokens"
          value={formatInr(totals.spentOnBookings)}
          Icon={Lock}
          tone="secondary"
          hint={`${totals.frozenWallets} wallet${totals.frozenWallets === 1 ? "" : "s"} on hold`}
        />
      </div>

      <div className="space-y-4">
        <h2 className="text-xl font-semibold">Withdrawals</h2>
        <StatusTabs
          tabs={withdrawalTabs}
          active={wf.status}
          href={(s) => href({ withdrawals: s, wPage: "1" })}
        />
        <div className="rounded-card border-border/60 overflow-x-auto border bg-white">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-surface text-muted text-left text-xs tracking-wide uppercase">
              <tr>
                <th className="px-4 py-3">Person</th>
                <th className="px-4 py-3">Amount and where to send it</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-border/60 divide-y">
              {withdrawals.rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="text-muted px-4 py-10 text-center">
                    No withdrawals here.
                  </td>
                </tr>
              ) : (
                withdrawals.rows.map((w) => (
                  <tr key={w.id} className="align-top">
                    <td className="px-4 py-3">
                      <Link
                        href={`/admin/wallets/${w.user_id}` as Route}
                        className="text-primary font-medium hover:underline"
                      >
                        {name(w.person)}
                      </Link>
                      <p className="text-muted text-xs">
                        {w.person ? roleLabel[w.person.role] : ""} · {w.person?.phone ?? "no phone"}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{formatInr(w.amount)}</p>
                      <p className="text-xs">{w.destination}</p>
                      <p className="text-muted text-xs">Asked {formatDateTime(w.requested_at)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={withdrawalTone[w.status]}>
                        {withdrawalStatusLabels[w.status]}
                      </Badge>
                      {w.reference ? (
                        <p className="text-muted mt-1 font-mono text-xs">Ref {w.reference}</p>
                      ) : null}
                      {w.review_note ? (
                        <p className="text-muted mt-1 text-xs">{w.review_note}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end">
                        {w.status === "requested" ? (
                          <WithdrawalReviewForm withdrawalId={w.id} />
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <p className="text-muted text-xs">
          Send the money first by UPI or bank transfer, then record the UTR. Full bank details are
          on the Payout details page.
        </p>
        <Pagination
          page={wf.page}
          pageSize={PAGE_SIZE}
          total={withdrawals.total}
          makeHref={(p) => href({ wPage: String(p) })}
        />
      </div>

      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-xl font-semibold">People&apos;s wallets</h2>
          <form method="get" action="/admin/wallets" role="search" className="flex gap-2">
            <input type="hidden" name="withdrawals" value={wf.status} />
            <label className="sr-only" htmlFor="q">
              Search name, email or phone
            </label>
            <input
              id="q"
              name="q"
              defaultValue={lf.q}
              placeholder="Name, email or phone"
              className="rounded-pill border-border focus:border-primary h-10 border px-4 text-sm focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-pill bg-primary inline-flex h-10 items-center px-4 text-sm font-medium text-white"
            >
              Search
            </button>
          </form>
        </div>
        <div className="rounded-card border-border/60 overflow-x-auto border bg-white">
          <table className="w-full min-w-[700px] text-sm">
            <thead className="bg-surface text-muted text-left text-xs tracking-wide uppercase">
              <tr>
                <th className="px-4 py-3">Person</th>
                <th className="px-4 py-3">Balance</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-border/60 divide-y">
              {wallets.rows.length === 0 ? (
                <tr>
                  <td colSpan={3} className="text-muted px-4 py-10 text-center">
                    {lf.q ? "No wallet matches that search." : "No wallets yet."}
                  </td>
                </tr>
              ) : (
                wallets.rows.map((w) => (
                  <tr key={w.user_id}>
                    <td className="px-4 py-3">
                      <Link
                        href={`/admin/wallets/${w.user_id}` as Route}
                        className="text-primary font-medium hover:underline"
                      >
                        {name(w.person)}
                      </Link>
                      <p className="text-muted text-xs">
                        {w.person ? roleLabel[w.person.role] : ""} ·{" "}
                        {w.person?.phone ?? w.person?.email ?? ""}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-semibold">{formatInr(w.balance)}</td>
                    <td className="px-4 py-3">
                      {w.is_frozen ? (
                        <Badge tone="danger">On hold</Badge>
                      ) : (
                        <Badge tone="success">Active</Badge>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          page={lf.page}
          pageSize={PAGE_SIZE}
          total={wallets.total}
          makeHref={(p) => href({ page: String(p) })}
        />
      </div>

      <Card>
        <CardHeader
          title="Wallet settings"
          description="Rewards per referral are set on the Referrals page."
        />
        <CardBody>
          <WalletSettingsForm
            enabled={settings.wallet_enabled}
            seekerCap={Number(settings.wallet_seeker_spend_cap)}
            ownerCap={Number(settings.wallet_owner_withdraw_cap)}
            ownerMin={Number(settings.wallet_owner_min_withdraw)}
            partnerMin={Number(settings.referral_min_payout)}
            tokenAmount={Number(settings.booking_token_amount)}
          />
        </CardBody>
      </Card>
    </section>
  );
}
