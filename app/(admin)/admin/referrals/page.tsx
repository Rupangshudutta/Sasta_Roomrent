import type { Metadata, Route } from "next";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { PAGE_SIZE } from "@/features/admin/schema";
import { getPlatformSettings } from "@/features/catalog/queries";
import { reviewRewardAction, updateLeadAction } from "@/features/referrals/actions";
import {
  RecordPayoutForm,
  ReferralSettingsForm,
} from "@/features/referrals/components/admin-forms";
import { DecisionForm } from "@/features/referrals/components/decision-form";
import { StatusTabs } from "@/features/referrals/components/status-tabs";
import {
  getAdminBalances,
  getAdminLeads,
  getAdminRecentPayouts,
  getAdminRewards,
} from "@/features/referrals/queries";
import {
  leadStatusFilterSchema,
  leadStatusLabels,
  rewardStatusFilterSchema,
  rewardStatusLabels,
} from "@/features/referrals/schema";
import { formatDate, formatDateTime, formatInr } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Referrals" };

const rewardTabs = [
  { value: "pending", label: "To review" },
  { value: "approved", label: "Approved" },
  { value: "paid", label: "Paid" },
  { value: "rejected", label: "Rejected" },
  { value: "all", label: "All" },
] as const;
const leadTabs = [
  { value: "submitted", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "joined", label: "Joined" },
  { value: "rejected", label: "Rejected" },
  { value: "all", label: "All" },
] as const;
const rewardTone = {
  pending: "warning",
  approved: "info",
  rejected: "danger",
  paid: "success",
} as const;
const leadTone = {
  submitted: "neutral",
  contacted: "info",
  joined: "success",
  rejected: "danger",
} as const;
const name = (p: { first_name: string; last_name: string } | null) =>
  p ? `${p.first_name} ${p.last_name}`.trim() : "—";

export default async function AdminReferralsPage({ searchParams }: PageProps<"/admin/referrals">) {
  const raw = await searchParams;
  const rewardFilter = rewardStatusFilterSchema.parse({
    status: raw.rewards,
    page: raw.rewardsPage,
  });
  const leadFilter = leadStatusFilterSchema.parse({ status: raw.leads, page: raw.leadsPage });
  const [settings, balances, rewards, leads, payouts] = await Promise.all([
    getPlatformSettings(),
    getAdminBalances(),
    getAdminRewards(rewardFilter.status, rewardFilter.page, PAGE_SIZE),
    getAdminLeads(leadFilter.status, leadFilter.page, PAGE_SIZE),
    getAdminRecentPayouts(),
  ]);

  const href = (
    next: Partial<Record<"rewards" | "rewardsPage" | "leads" | "leadsPage", string>>,
  ) => {
    const params = new URLSearchParams({
      rewards: rewardFilter.status,
      leads: leadFilter.status,
      ...(rewardFilter.page > 1 ? { rewardsPage: String(rewardFilter.page) } : {}),
      ...(leadFilter.page > 1 ? { leadsPage: String(leadFilter.page) } : {}),
      ...next,
    });
    return `/admin/referrals?${params.toString()}` as Route;
  };

  return (
    <section className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Referrals</h1>
        <p className="text-muted text-sm">
          A reward is created when a referred owner&apos;s first listing is approved. Review each
          one, pay approved rewards by hand once a person reaches the minimum, then record the
          payment reference here.
        </p>
      </div>

      <Card>
        <CardHeader
          title="Ready to pay"
          description={`People whose approved rewards reach ${formatInr(settings.referral_min_payout)}. Send the money first, then record the UTR.`}
        />
        <CardBody>
          {balances.length === 0 ? (
            <p className="text-muted text-sm">Nobody has reached the minimum yet.</p>
          ) : (
            <ul className="divide-border/60 divide-y text-sm">
              {balances.map((b) => (
                <li
                  key={b.recipient_id}
                  className="flex flex-wrap items-start justify-between gap-3 py-3"
                >
                  <div>
                    <p className="font-medium">
                      {b.first_name} {b.last_name} <Badge tone="neutral">{b.role}</Badge>
                    </p>
                    <p className="text-muted text-xs">
                      {formatInr(b.approved_amount)} for {b.approved_count} referral
                      {b.approved_count === 1 ? "" : "s"} · {b.phone ?? "no phone"}
                    </p>
                    {!b.has_payout_details ? (
                      <p className="text-danger text-xs">
                        No payout details yet; ask them to add a UPI ID.
                      </p>
                    ) : null}
                  </div>
                  <RecordPayoutForm recipientId={b.recipient_id} disabled={!b.has_payout_details} />
                </li>
              ))}
            </ul>
          )}
          <p className="text-muted mt-4 text-xs">
            UPI IDs and masked bank details are on the Payout details page.
          </p>
        </CardBody>
      </Card>

      <div className="space-y-4">
        <h2 className="text-xl font-semibold">Rewards</h2>
        <StatusTabs
          tabs={rewardTabs}
          active={rewardFilter.status}
          href={(s) => href({ rewards: s, rewardsPage: "1" })}
        />
        <div className="rounded-card border-border/60 overflow-x-auto border bg-white">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-surface text-muted text-left text-xs tracking-wide uppercase">
              <tr>
                <th className="px-4 py-3">Referrer</th>
                <th className="px-4 py-3">Owner and listing</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-border/60 divide-y">
              {rewards.rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-muted px-4 py-10 text-center">
                    No rewards here.
                  </td>
                </tr>
              ) : (
                rewards.rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="px-4 py-3">
                      <p className="font-medium">{name(r.referrer)}</p>
                      <p className="text-muted text-xs">
                        {r.referrer?.role ?? ""} · {r.referrer?.phone ?? "no phone"} ·{" "}
                        {r.source === "lead" ? "from a lead" : "code at sign-up"}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{name(r.owner)}</p>
                      <p className="text-muted text-xs">{r.owner?.phone ?? "no phone"}</p>
                      {r.property ? (
                        <a
                          href={`/admin/listings/${r.property.id}`}
                          className="text-primary text-xs hover:underline"
                        >
                          {r.property.title} ({r.property.status})
                        </a>
                      ) : (
                        <p className="text-muted text-xs">Listing removed</p>
                      )}
                      <p className="text-muted text-xs">{formatDate(r.created_at)}</p>
                    </td>
                    <td className="px-4 py-3 font-semibold">{formatInr(r.amount)}</td>
                    <td className="px-4 py-3">
                      <Badge tone={rewardTone[r.status]}>{rewardStatusLabels[r.status]}</Badge>
                      {r.review_note ? (
                        <p className="text-muted mt-1 text-xs">{r.review_note}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end">
                        {r.status === "pending" || r.status === "approved" ? (
                          <DecisionForm
                            action={reviewRewardAction}
                            hidden={{ rewardId: r.id }}
                            field="decision"
                            notePlaceholder="Needed to reject"
                            choices={[
                              ...(r.status === "pending"
                                ? [
                                    {
                                      value: "approve",
                                      label: "Approve",
                                      variant: "primary" as const,
                                    },
                                  ]
                                : []),
                              { value: "reject", label: "Reject", variant: "danger" as const },
                            ]}
                          />
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          page={rewardFilter.page}
          pageSize={PAGE_SIZE}
          total={rewards.total}
          makeHref={(page) => href({ rewardsPage: String(page) })}
        />
      </div>

      <div className="space-y-4">
        <h2 className="text-xl font-semibold">Owner leads from partners</h2>
        <p className="text-muted text-sm">
          Call the owner to check the lead. A lead turns into &quot;Joined&quot; by itself when the
          owner&apos;s first listing is approved.
        </p>
        <StatusTabs
          tabs={leadTabs}
          active={leadFilter.status}
          href={(s) => href({ leads: s, leadsPage: "1" })}
        />
        <div className="rounded-card border-border/60 overflow-x-auto border bg-white">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-surface text-muted text-left text-xs tracking-wide uppercase">
              <tr>
                <th className="px-4 py-3">Owner</th>
                <th className="px-4 py-3">Partner</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Update</th>
              </tr>
            </thead>
            <tbody className="divide-border/60 divide-y">
              {leads.rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="text-muted px-4 py-10 text-center">
                    No leads here.
                  </td>
                </tr>
              ) : (
                leads.rows.map((l) => (
                  <tr key={l.id} className="align-top">
                    <td className="px-4 py-3">
                      <p className="font-medium">
                        {l.owner_name} · {l.owner_phone}
                      </p>
                      <p className="text-muted text-xs">
                        {formatDate(l.created_at)}
                        {l.area ? ` · ${l.area}` : ""}
                      </p>
                      {l.notes ? (
                        <p className="text-muted text-xs whitespace-pre-line">{l.notes}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <p>{name(l.partner)}</p>
                      <p className="text-muted text-xs">{l.partner?.phone ?? ""}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={leadTone[l.status]}>{leadStatusLabels[l.status]}</Badge>
                      {l.admin_note ? (
                        <p className="text-muted mt-1 text-xs">{l.admin_note}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end">
                        {l.status === "submitted" || l.status === "contacted" ? (
                          <DecisionForm
                            action={updateLeadAction}
                            hidden={{ leadId: l.id }}
                            field="status"
                            noteLabel="Note (the partner sees it)"
                            choices={[
                              ...(l.status === "submitted"
                                ? [
                                    {
                                      value: "contacted",
                                      label: "Mark contacted",
                                      variant: "outline" as const,
                                    },
                                  ]
                                : []),
                              { value: "rejected", label: "Reject", variant: "danger" as const },
                            ]}
                          />
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          page={leadFilter.page}
          pageSize={PAGE_SIZE}
          total={leads.total}
          makeHref={(page) => href({ leadsPage: String(page) })}
        />
      </div>

      <Card>
        <CardHeader title="Recent payouts" />
        <CardBody>
          {payouts.length === 0 ? (
            <p className="text-muted text-sm">No payouts recorded yet.</p>
          ) : (
            <ul className="divide-border/60 divide-y text-sm">
              {payouts.map((p) => (
                <li key={p.id} className="flex flex-wrap justify-between gap-2 py-3">
                  <div>
                    <p className="font-medium">
                      {name(p.recipient)} · {formatInr(p.amount)}
                    </p>
                    <p className="text-muted text-xs">
                      {formatDateTime(p.paid_at)} · {p.reward_count} reward
                      {p.reward_count === 1 ? "" : "s"} · {p.destination}
                    </p>
                  </div>
                  <span className="text-muted font-mono text-xs">Ref {p.reference}</span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Referral settings" />
        <CardBody className="space-y-4">
          <Alert tone="info">Changing the reward only affects rewards earned from now on.</Alert>
          <ReferralSettingsForm
            rewardAmount={Number(settings.referral_reward_amount)}
            minPayout={Number(settings.referral_min_payout)}
          />
        </CardBody>
      </Card>
    </section>
  );
}
