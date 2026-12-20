import type { Metadata, Route } from "next";

import { Badge } from "@/components/ui/badge";
import { Pagination } from "@/components/ui/pagination";
import { PAGE_SIZE } from "@/features/admin/schema";
import { reviewPartnerAction } from "@/features/referrals/actions";
import { DecisionForm } from "@/features/referrals/components/decision-form";
import { StatusTabs } from "@/features/referrals/components/status-tabs";
import { getAdminPartners } from "@/features/referrals/queries";
import { partnerStatusFilterSchema, partnerStatusLabels } from "@/features/referrals/schema";
import { formatDate } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Partners" };

const tabs = [
  { value: "pending", label: "Waiting" },
  { value: "approved", label: "Approved" },
  { value: "suspended", label: "Paused" },
  { value: "rejected", label: "Not approved" },
  { value: "all", label: "All" },
] as const;
const tone = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
  suspended: "neutral",
} as const;

export default async function AdminPartnersPage({ searchParams }: PageProps<"/admin/partners">) {
  const filter = partnerStatusFilterSchema.parse(await searchParams);
  const { rows, total } = await getAdminPartners(filter.status, filter.page, PAGE_SIZE);
  const href = (status: string, page = 1) =>
    `/admin/partners?status=${status}${page > 1 ? `&page=${page}` : ""}` as Route;

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Listing partners</h1>
        <p className="text-muted text-sm">
          Partners bring room owners to Sasta Room. Approve a partner before they can add owner
          leads; a paused or rejected partner stops earning. Every decision is audited and sent to
          the partner.
        </p>
      </div>
      <StatusTabs tabs={tabs} active={filter.status} href={(s) => href(s)} />
      <div className="rounded-card border-border/60 overflow-x-auto border bg-white">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-surface text-muted text-left text-xs tracking-wide uppercase">
            <tr>
              <th className="px-4 py-3">Partner</th>
              <th className="px-4 py-3">Works in</th>
              <th className="px-4 py-3">Joined</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Decision</th>
            </tr>
          </thead>
          <tbody className="divide-border/60 divide-y">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-muted px-4 py-10 text-center">
                  No partners here.
                </td>
              </tr>
            ) : (
              rows.map((p) => (
                <tr key={p.user_id} className="align-top">
                  <td className="px-4 py-3">
                    <p className="font-medium">
                      {p.person ? `${p.person.first_name} ${p.person.last_name}` : "—"}
                    </p>
                    <p className="text-muted text-xs">
                      {p.person?.phone ?? "no phone"} · {p.person?.email ?? "no email"}
                    </p>
                    <p className="text-muted font-mono text-xs">{p.person?.referral_code}</p>
                  </td>
                  <td className="px-4 py-3">{p.work_area ?? "—"}</td>
                  <td className="px-4 py-3">{p.person ? formatDate(p.person.created_at) : "—"}</td>
                  <td className="px-4 py-3">
                    <Badge tone={tone[p.status]}>{partnerStatusLabels[p.status]}</Badge>
                    {p.review_note ? (
                      <p className="text-muted mt-1 text-xs">{p.review_note}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end">
                      <DecisionForm
                        action={reviewPartnerAction}
                        hidden={{ userId: p.user_id }}
                        field="status"
                        notePlaceholder="Needed to reject or pause"
                        choices={[
                          ...(p.status !== "approved"
                            ? [{ value: "approved", label: "Approve", variant: "primary" as const }]
                            : []),
                          ...(p.status === "approved"
                            ? [{ value: "suspended", label: "Pause", variant: "outline" as const }]
                            : []),
                          ...(p.status !== "rejected"
                            ? [{ value: "rejected", label: "Reject", variant: "danger" as const }]
                            : []),
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Pagination
        page={filter.page}
        pageSize={PAGE_SIZE}
        total={total}
        makeHref={(page) => href(filter.status, page)}
      />
    </section>
  );
}
