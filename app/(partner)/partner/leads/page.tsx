import { ClipboardList } from "lucide-react";
import type { Metadata, Route } from "next";

import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { LeadForm } from "@/features/referrals/components/lead-form";
import { PartnerStatusAlert } from "@/features/referrals/components/partner-status";
import { getMyLeads, getMyPartnerProfile } from "@/features/referrals/queries";
import { leadStatusLabels } from "@/features/referrals/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Owner leads" };

const PAGE_SIZE = 20;
const tone = {
  submitted: "neutral",
  contacted: "info",
  joined: "success",
  rejected: "danger",
} as const;

export default async function PartnerLeadsPage({ searchParams }: PageProps<"/partner/leads">) {
  const raw = await searchParams;
  const page = Math.max(1, Number(raw.page) || 1);
  const user = await getCurrentUser();
  if (!user) return null;
  const [partner, leads] = await Promise.all([
    getMyPartnerProfile(user.id),
    getMyLeads(page, PAGE_SIZE),
  ]);

  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Owner leads</h1>
        <p className="text-muted text-sm">
          Add each owner you talk to. If they sign up with this mobile number and forget your code,
          you still get the credit, as long as you added them first.
        </p>
      </div>
      <PartnerStatusAlert partner={partner} />
      {partner?.status === "approved" ? (
        <Card>
          <CardHeader title="Add a lead" />
          <CardBody>
            <LeadForm />
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <CardHeader title="Your leads" description={`${leads.total} in total`} />
        <CardBody>
          {leads.rows.length === 0 ? (
            <EmptyState
              Icon={ClipboardList}
              title="No leads yet"
              body="Owners you add appear here with their status."
            />
          ) : (
            <ul className="divide-border/60 divide-y text-sm">
              {leads.rows.map((l) => (
                <li key={l.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {l.owner_name} · {l.owner_phone}
                    </p>
                    <p className="text-muted text-xs">
                      {formatDate(l.created_at)}
                      {l.area ? ` · ${l.area}` : ""}
                      {l.admin_note ? ` · Our team: ${l.admin_note}` : ""}
                    </p>
                  </div>
                  <Badge tone={tone[l.status]}>{leadStatusLabels[l.status]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={leads.total}
        makeHref={(p) => `/partner/leads?page=${p}` as Route}
      />
    </section>
  );
}
