import type { Metadata } from "next";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Pagination } from "@/components/ui/pagination";
import { PAGE_SIZE } from "@/features/admin/schema";
import { RevealAccountButton } from "@/features/payouts/components/reveal-account-button";
import { getAdminPayoutAccounts } from "@/features/payouts/queries";
import { isGatewayConfigured } from "@/lib/payments/registry";
import { formatDateTime } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Payout details" };

const tone = { verified: "success", unverified: "warning", failed: "danger" } as const;

export default async function AdminPayoutsPage({ searchParams }: PageProps<"/admin/payouts">) {
  const raw = await searchParams;
  const page = Math.max(1, Number(raw.page) || 1);
  const { rows, total } = await getAdminPayoutAccounts(page, PAGE_SIZE);

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Payout details</h1>
        <p className="text-muted text-sm">
          Where to send owners&apos; booking tokens and anyone&apos;s referral rewards. Payouts are
          made by hand for now; showing a full account number is recorded in the audit log.
        </p>
      </div>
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
