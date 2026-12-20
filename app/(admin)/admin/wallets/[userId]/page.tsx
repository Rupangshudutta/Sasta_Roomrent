import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { AdjustWalletForm, FreezeWalletForm } from "@/features/wallet/components/wallet-forms";
import { EntryList, WALLET_PAGE_SIZE } from "@/features/wallet/components/wallet-section";
import {
  getAdminPerson,
  getWallet,
  getWalletEntries,
  getWithdrawals,
} from "@/features/wallet/queries";
import { withdrawalStatusLabels } from "@/features/wallet/schema";
import { formatDateTime, formatInr } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Wallet" };

const pageSchema = z.coerce.number().int().min(1).catch(1);
const withdrawalTone = {
  requested: "warning",
  paid: "success",
  rejected: "danger",
  cancelled: "neutral",
} as const;

export default async function AdminWalletPage({
  params,
  searchParams,
}: PageProps<"/admin/wallets/[userId]">) {
  const { userId } = await params;
  if (!z.uuid().safeParse(userId).success) notFound();
  const page = pageSchema.parse((await searchParams).page);
  const [person, wallet, entries, withdrawals] = await Promise.all([
    getAdminPerson(userId),
    getWallet(userId),
    getWalletEntries(userId, page, WALLET_PAGE_SIZE),
    getWithdrawals(userId, 50),
  ]);
  if (!person) notFound();

  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href="/admin/wallets" className="text-primary text-sm hover:underline">
          ← All wallets
        </Link>
        <h1 className="mt-1 text-2xl font-bold">
          {person.first_name} {person.last_name}
        </h1>
        <p className="text-muted text-sm">
          {person.role} · {person.phone ?? "no phone"} · {person.email ?? "no email"}
        </p>
      </div>

      <Card>
        <CardBody className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-muted text-sm">Balance</p>
            <p className="text-3xl font-bold">{formatInr(wallet.balance)}</p>
          </div>
          {wallet.is_frozen ? (
            <Badge tone="danger">On hold</Badge>
          ) : (
            <Badge tone="success">Active</Badge>
          )}
        </CardBody>
      </Card>
      {wallet.is_frozen ? (
        <Alert tone="error" title="On hold">
          Since {formatDateTime(wallet.frozen_at)}
          {wallet.frozen_reason ? `: ${wallet.frozen_reason}` : ""}. They cannot spend or withdraw.
        </Alert>
      ) : null}

      {person.role === "admin" ? null : (
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader
              title="Add or take money"
              description="Recorded in the ledger and the audit log; the person is told."
            />
            <CardBody>
              <AdjustWalletForm userId={userId} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title={wallet.is_frozen ? "Release the wallet" : "Put the wallet on hold"}
              description="On hold: rewards still arrive, but nothing can be spent or withdrawn."
            />
            <CardBody>
              <FreezeWalletForm userId={userId} frozen={wallet.is_frozen} />
            </CardBody>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader title="Withdrawals" />
        <CardBody>
          {withdrawals.length === 0 ? (
            <p className="text-muted text-sm">No withdrawals.</p>
          ) : (
            <ul className="divide-border/60 divide-y text-sm">
              {withdrawals.map((w) => (
                <li key={w.id} className="flex flex-wrap justify-between gap-2 py-3">
                  <div>
                    <p className="font-medium">
                      {formatInr(w.amount)} · {w.destination}
                    </p>
                    <p className="text-muted text-xs">
                      {formatDateTime(w.requested_at)}
                      {w.reference ? ` · Ref ${w.reference}` : ""}
                      {w.review_note ? ` · ${w.review_note}` : ""}
                    </p>
                  </div>
                  <Badge tone={withdrawalTone[w.status]}>{withdrawalStatusLabels[w.status]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Ledger" description="Every change to this wallet, newest first." />
        <CardBody className="space-y-3">
          <EntryList entries={entries.rows} />
          <Pagination
            page={page}
            pageSize={WALLET_PAGE_SIZE}
            total={entries.total}
            makeHref={(p) => `/admin/wallets/${userId}?page=${p}` as Route}
          />
        </CardBody>
      </Card>
    </section>
  );
}
