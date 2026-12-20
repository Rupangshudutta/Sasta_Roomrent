import { Lock, WalletMinimal } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { ActionButton } from "@/components/ui/action-button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { getPlatformSettings } from "@/features/catalog/queries";
import { getMyPayoutAccount } from "@/features/payouts/queries";
import type { UserRole } from "@/lib/auth/session";
import { formatDateTime, formatInr } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

import { cancelWithdrawalAction } from "../actions";
import {
  getWallet,
  getWalletEntries,
  getWithdrawals,
  type WalletEntry,
  type WalletWithdrawal,
} from "../queries";
import { entryKindLabels, withdrawalStatusLabels, withdrawLimits } from "../schema";
import { WithdrawForm } from "./wallet-forms";

export const WALLET_PAGE_SIZE = 20;

const withdrawalTone = {
  requested: "warning",
  paid: "success",
  rejected: "danger",
  cancelled: "neutral",
} as const;

/**
 * The wallet for one person: balance, how they can use it (by role), withdrawals for owners
 * and partners, and the ledger. Shared by the room seeker, owner and partner pages.
 */
export async function WalletSection({
  userId,
  role,
  page,
  makeHref,
  payoutDetailsHref,
}: {
  userId: string;
  role: UserRole;
  page: number;
  makeHref: (page: number) => Route;
  /** Where this role adds a UPI ID or bank account (owners and partners). */
  payoutDetailsHref?: Route;
}) {
  const canWithdraw = role === "owner" || role === "partner";
  const [wallet, entries, withdrawals, settings, account] = await Promise.all([
    getWallet(userId),
    getWalletEntries(userId, page, WALLET_PAGE_SIZE),
    canWithdraw ? getWithdrawals(userId) : Promise.resolve([] as WalletWithdrawal[]),
    getPlatformSettings(),
    canWithdraw ? getMyPayoutAccount(userId) : Promise.resolve(null),
  ]);
  const balance = Number(wallet.balance);
  const enabled = settings.wallet_enabled;
  const limits = withdrawLimits(
    role,
    {
      ownerMin: Number(settings.wallet_owner_min_withdraw),
      ownerCap: Number(settings.wallet_owner_withdraw_cap),
      partnerMin: Number(settings.referral_min_payout),
    },
    balance,
  );
  const open = withdrawals.find((w) => w.status === "requested");

  const howToUse =
    role === "tenant"
      ? `Use up to ${formatInr(settings.wallet_seeker_spend_cap)} on each booking token: tick "Use wallet money" when you pay. Wallet money cannot be withdrawn.`
      : role === "owner"
        ? `Withdraw ${formatInr(settings.wallet_owner_min_withdraw)} to ${formatInr(settings.wallet_owner_withdraw_cap)} at a time to your UPI ID or bank account.`
        : `Withdraw your whole balance to your UPI ID or bank account once it reaches ${formatInr(settings.referral_min_payout)}.`;

  return (
    <div className="space-y-6">
      <Card>
        <CardBody className="flex flex-wrap items-center gap-4">
          <span
            className={cn(
              "flex h-12 w-12 shrink-0 items-center justify-center rounded-full",
              wallet.is_frozen ? "bg-danger/10 text-danger" : "bg-primary/10 text-primary",
            )}
          >
            {wallet.is_frozen ? (
              <Lock className="h-6 w-6" aria-hidden />
            ) : (
              <WalletMinimal className="h-6 w-6" aria-hidden />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-muted text-sm">Wallet balance</p>
            <p className={cn("text-3xl font-bold", balance < 0 && "text-danger")}>
              {formatInr(balance)}
            </p>
            <p className="text-muted mt-1 text-sm">{howToUse}</p>
          </div>
        </CardBody>
      </Card>

      {wallet.is_frozen ? (
        <Alert tone="error" title="Your wallet is on hold">
          You cannot spend or withdraw it for now.{" "}
          {wallet.frozen_reason ? `Reason: ${wallet.frozen_reason}. ` : ""}Contact support if you
          have questions.
        </Alert>
      ) : !enabled ? (
        <Alert tone="info">
          Wallet payments and withdrawals are paused right now. Your balance is safe.
        </Alert>
      ) : null}

      {canWithdraw && limits ? (
        <Card>
          <CardHeader
            title="Withdraw"
            description="We send it by hand and message you the payment reference."
          />
          <CardBody>
            {open ? (
              <p className="text-sm">
                Your withdrawal of {formatInr(open.amount)} is waiting to be paid. You can ask again
                once it is paid.
              </p>
            ) : !account ? (
              <p className="text-sm">
                Add your UPI ID or bank account first
                {payoutDetailsHref ? (
                  <>
                    {" "}
                    on the{" "}
                    <Link href={payoutDetailsHref} className="text-primary hover:underline">
                      payout details
                    </Link>{" "}
                    page
                  </>
                ) : null}
                .
              </p>
            ) : wallet.is_frozen || !enabled ? (
              <p className="text-muted text-sm">Withdrawals are not available right now.</p>
            ) : balance < limits.min ? (
              <p className="text-muted text-sm">
                You can withdraw once your balance reaches {formatInr(limits.min)}.
              </p>
            ) : (
              <WithdrawForm min={limits.min} max={limits.max} defaultAmount={limits.max} />
            )}
          </CardBody>
        </Card>
      ) : null}

      {canWithdraw ? (
        <Card>
          <CardHeader title="Withdrawals" />
          <CardBody>
            <WithdrawalList withdrawals={withdrawals} />
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Wallet history" />
        <CardBody className="space-y-3">
          <EntryList entries={entries.rows} />
          <Pagination
            page={page}
            pageSize={WALLET_PAGE_SIZE}
            total={entries.total}
            makeHref={makeHref}
          />
        </CardBody>
      </Card>
    </div>
  );
}

export function EntryList({ entries }: { entries: WalletEntry[] }) {
  if (entries.length === 0)
    return (
      <p className="text-muted text-sm">Nothing yet. Approved referral rewards show up here.</p>
    );
  return (
    <ul className="divide-border/60 divide-y text-sm">
      {entries.map((e) => {
        const amount = Number(e.amount);
        return (
          <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="min-w-0">
              <p className="font-medium">{entryKindLabels[e.kind]}</p>
              <p className="text-muted text-xs">
                {formatDateTime(e.created_at)}
                {e.note ? ` · ${e.note}` : ""}
              </p>
            </div>
            <div className="text-right">
              <p className={cn("font-semibold", amount > 0 ? "text-success" : "text-ink")}>
                {amount > 0 ? "+" : "−"}
                {formatInr(Math.abs(amount))}
              </p>
              <p className="text-muted text-xs">Balance {formatInr(e.balance_after)}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function WithdrawalList({ withdrawals }: { withdrawals: WalletWithdrawal[] }) {
  if (withdrawals.length === 0) return <p className="text-muted text-sm">No withdrawals yet.</p>;
  return (
    <ul className="divide-border/60 divide-y text-sm">
      {withdrawals.map((w) => (
        <li key={w.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
          <div className="min-w-0">
            <p className="font-medium">
              {formatInr(w.amount)}{" "}
              <span className="text-muted font-normal">· {w.destination}</span>
            </p>
            <p className="text-muted text-xs">
              Asked {formatDateTime(w.requested_at)}
              {w.reference ? ` · Ref ${w.reference}` : ""}
              {w.review_note && w.status === "rejected" ? ` · ${w.review_note}` : ""}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <Badge tone={withdrawalTone[w.status]}>{withdrawalStatusLabels[w.status]}</Badge>
            {w.status === "requested" ? (
              <ActionButton
                variant="ghost"
                size="sm"
                action={cancelWithdrawalAction.bind(null, w.id)}
                confirmMessage="Cancel this withdrawal? The money goes back to your wallet."
              >
                Cancel
              </ActionButton>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
