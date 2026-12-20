import { BadgeIndianRupee, CircleCheck, Hourglass, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { StatTile } from "@/components/ui/stat-tile";
import { formatDate, formatDateTime, formatInr } from "@/lib/utils/format";

import type { MyPayout, MyReward, ReferralTotals } from "../queries";
import { rewardStatusLabels } from "../schema";

const rewardTone = {
  pending: "warning",
  approved: "info",
  rejected: "danger",
  paid: "success",
} as const;

export function ReferralTotalsGrid({
  totals,
  minPayout,
}: {
  totals: ReferralTotals;
  minPayout: number;
}) {
  const remaining = Math.max(minPayout - totals.approved, 0);
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatTile label="Owners referred" value={totals.ownersReferred} Icon={Users} />
      <StatTile
        label="Waiting for review"
        value={formatInr(totals.pending)}
        Icon={Hourglass}
        tone="warning"
      />
      <StatTile
        label="Approved, not paid yet"
        value={formatInr(totals.approved)}
        Icon={BadgeIndianRupee}
        tone="secondary"
        hint={
          remaining > 0
            ? `${formatInr(remaining)} more to reach the ${formatInr(minPayout)} payout minimum`
            : "Ready for the next payout"
        }
      />
      <StatTile
        label="Paid to you"
        value={formatInr(totals.paid)}
        Icon={CircleCheck}
        tone="success"
      />
    </div>
  );
}

export function RewardList({ rewards }: { rewards: MyReward[] }) {
  if (rewards.length === 0) {
    return (
      <p className="text-muted text-sm">
        No rewards yet. You earn one when an owner you referred gets their first listing approved.
      </p>
    );
  }
  return (
    <ul className="divide-border/60 divide-y text-sm">
      {rewards.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="min-w-0">
            <p className="font-medium">
              {r.owner_label}
              {r.property ? (
                <span className="text-muted font-normal"> · {r.property.title}</span>
              ) : null}
            </p>
            <p className="text-muted text-xs">
              {formatDate(r.created_at)} ·{" "}
              {r.source === "lead" ? "From your lead" : "Used your code"}
              {r.status === "rejected" && r.review_note ? ` · ${r.review_note}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-semibold">{formatInr(r.amount)}</span>
            <Badge tone={rewardTone[r.status]}>{rewardStatusLabels[r.status]}</Badge>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function PayoutHistory({ payouts }: { payouts: MyPayout[] }) {
  if (payouts.length === 0) return <p className="text-muted text-sm">No payouts yet.</p>;
  return (
    <ul className="divide-border/60 divide-y text-sm">
      {payouts.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div>
            <p className="font-medium">{formatInr(p.amount)}</p>
            <p className="text-muted text-xs">
              {formatDateTime(p.paid_at)} · {p.reward_count} referral
              {p.reward_count === 1 ? "" : "s"} · {p.destination}
            </p>
          </div>
          <span className="text-muted font-mono text-xs">Ref {p.reference}</span>
        </li>
      ))}
    </ul>
  );
}
