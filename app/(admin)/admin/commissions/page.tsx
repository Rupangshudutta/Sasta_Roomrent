import type { Route } from "next";
import { Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { getPlatformSettings } from "@/features/catalog/queries";
import { PAGE_SIZE } from "@/features/admin/schema";
import {
  DefaultCommissionForm,
  OwnerCommissionForm,
} from "@/features/payouts/components/commission-forms";
import { getOwnerCommissions } from "@/features/payouts/queries";
import { cn } from "@/lib/utils/cn";
import { formatDateTime, formatInrExact } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Commission" };

/**
 * Admin: Sasta Room's commission on booking tokens (issue #61). One default for every owner,
 * and an own rate for any owner. Each token keeps the rate in force when it was paid.
 */
export default async function AdminCommissionsPage({
  searchParams,
}: PageProps<"/admin/commissions">) {
  const raw = await searchParams;
  const q = typeof raw.q === "string" ? raw.q.slice(0, 80) : "";
  const onlyCustom = raw.only === "custom";
  const page = Math.max(1, Number(raw.page) || 1);
  const [settings, { rows, total }] = await Promise.all([
    getPlatformSettings(),
    getOwnerCommissions(q, onlyCustom, page, PAGE_SIZE),
  ]);
  const token = Number(settings.booking_token_amount);
  const defaultRate = Number(settings.commission_rate);

  const href = (next: { q?: string; only?: boolean; page?: number }) => {
    const params = new URLSearchParams();
    const nq = next.q ?? q;
    if (nq) params.set("q", nq);
    if (next.only ?? onlyCustom) params.set("only", "custom");
    if ((next.page ?? 1) > 1) params.set("page", String(next.page));
    const qs = params.toString();
    return `/admin/commissions${qs ? `?${qs}` : ""}` as Route;
  };
  const pill = (active: boolean) =>
    cn(
      "rounded-pill border px-3.5 py-1.5 text-sm font-medium",
      active
        ? "border-primary bg-primary text-white"
        : "border-border hover:border-primary/50 bg-white",
    );
  const split = (rate: number) => {
    const commission = Math.round(token * rate) / 100;
    return `${formatInrExact(commission)} kept, ${formatInrExact(token - commission)} to the owner`;
  };

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Commission</h1>
        <p className="text-muted text-sm">
          Every owner on Sasta Room, with the share of each booking token Sasta Room keeps. Agree
          the rate with an owner before you approve their first listing (it can also be set on the
          listing review page). A token keeps the rate in force when the tenant paid it, so a change
          applies to tokens paid from now on. Every change is recorded in the audit log.
        </p>
      </div>

      <Card>
        <CardHeader
          title="Default for every owner"
          description={`Now ${defaultRate}%: on a ${formatInrExact(token)} token that is ${split(defaultRate)}.`}
        />
        <CardBody>
          <DefaultCommissionForm rate={defaultRate} />
        </CardBody>
      </Card>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex gap-2">
          <Link href={href({ only: false })} className={pill(!onlyCustom)}>
            All owners
          </Link>
          <Link href={href({ only: true })} className={pill(onlyCustom)}>
            Own rate only
          </Link>
        </div>
        <form method="get" action="/admin/commissions" role="search" className="flex gap-2">
          {onlyCustom ? <input type="hidden" name="only" value="custom" /> : null}
          <label className="sr-only" htmlFor="q">
            Search owners by name, email or phone
          </label>
          <input
            id="q"
            name="q"
            defaultValue={q}
            placeholder="Name, email or phone"
            className="rounded-pill border-border focus:border-primary h-10 border px-4 text-sm focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-pill bg-primary inline-flex h-10 items-center gap-1 px-4 text-sm font-medium text-white"
          >
            <Search className="h-4 w-4" aria-hidden /> Search
          </button>
        </form>
      </div>

      <div className="rounded-card border-border/60 overflow-x-auto border bg-white">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-surface text-muted text-left text-xs tracking-wide uppercase">
            <tr>
              <th className="px-4 py-3">Owner</th>
              <th className="px-4 py-3">Commission now</th>
              <th className="px-4 py-3">Change</th>
            </tr>
          </thead>
          <tbody className="divide-border/60 divide-y">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={3} className="text-muted px-4 py-10 text-center">
                  No owners{q ? ` matching "${q}"` : ""}.
                </td>
              </tr>
            ) : (
              rows.map((o) => (
                <tr key={o.owner_id} className="align-top">
                  <td className="px-4 py-3">
                    {`${o.first_name} ${o.last_name}`.trim()}
                    <span className="text-muted block text-xs">{o.phone ?? o.email ?? ""}</span>
                    <span className="text-muted block text-xs">
                      {o.live_listings} live
                      {o.pending_listings > 0
                        ? ` · ${o.pending_listings} waiting for approval`
                        : ""}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-medium">{o.rate}%</span>{" "}
                    {o.custom_rate === null ? (
                      <Badge tone="neutral">default</Badge>
                    ) : (
                      <Badge tone="info">own rate</Badge>
                    )}
                    <span className="text-muted block text-xs">{split(o.rate)}</span>
                    {o.custom_rate !== null && o.updated_at ? (
                      <span className="text-muted block text-xs">
                        Set {formatDateTime(o.updated_at)}
                        {o.note ? ` · ${o.note}` : ""}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <OwnerCommissionForm
                      ownerId={o.owner_id}
                      customRate={o.custom_rate}
                      note={o.note}
                    />
                  </td>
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
        makeHref={(p) => href({ page: p })}
      />
    </section>
  );
}
