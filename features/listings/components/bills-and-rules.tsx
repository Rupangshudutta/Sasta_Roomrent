import { Check, X } from "lucide-react";
import type { ReactNode } from "react";

import { billLabels, electricityBillingLabels } from "@/lib/config/site";
import { formatInr } from "@/lib/utils/format";

import type { PropertyRow } from "../owner-queries";

type BillsAndRulesListing = Pick<
  PropertyRow,
  | "electricity_billing"
  | "electricity_rate"
  | "included_bills"
  | "smoking_allowed"
  | "drinking_allowed"
  | "gate_closing_time"
  | "guest_policy"
  | "guests_until"
  | "house_rules"
>;

/** "22:30:00" → "10:30 PM". Postgres `time` has no zone, so no conversion is needed. */
function formatTimeOfDay(value: string) {
  const [h = 0, m = 0] = value.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function guestRule(listing: BillsAndRulesListing) {
  if (listing.guest_policy === "not_allowed") return "Guests not allowed";
  if (listing.guest_policy === "until" && listing.guests_until)
    return `Guests allowed until ${formatTimeOfDay(listing.guests_until)}`;
  return "Guests allowed anytime";
}

function Rule({ ok, children }: { ok: boolean; children: ReactNode }) {
  const Icon = ok ? Check : X;
  return (
    <li className="rounded-card-sm bg-surface flex items-center gap-2 px-3 py-2 text-sm">
      <Icon className={ok ? "text-success h-4 w-4" : "text-danger h-4 w-4"} aria-hidden />
      {children}
    </li>
  );
}

/** Bills and house rules as tenants see them on the listing and admins in review. */
export function BillsAndRules({ listing }: { listing: BillsAndRulesListing }) {
  const electricity =
    listing.electricity_billing === "metered"
      ? `Electricity: ${electricityBillingLabels.metered.toLowerCase()}${
          listing.electricity_rate !== null ? ` (${formatInr(listing.electricity_rate)}/unit)` : ""
        }`
      : `Electricity: ${electricityBillingLabels.included.toLowerCase()}`;
  const included = new Set(listing.included_bills);

  return (
    <>
      <section>
        <h2 className="text-lg font-semibold">Bills</h2>
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Rule ok={listing.electricity_billing === "included"}>{electricity}</Rule>
          {Object.entries(billLabels).map(([key, label]) => (
            <Rule key={key} ok={included.has(key)}>
              {label} {included.has(key) ? "included" : "not included"}
            </Rule>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="text-lg font-semibold">House rules</h2>
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Rule ok={listing.smoking_allowed}>
            Smoking {listing.smoking_allowed ? "allowed" : "not allowed"}
          </Rule>
          <Rule ok={listing.drinking_allowed}>
            Drinking {listing.drinking_allowed ? "allowed" : "not allowed"}
          </Rule>
          <Rule ok={listing.gate_closing_time === null}>
            {listing.gate_closing_time
              ? `Gate closes at ${formatTimeOfDay(listing.gate_closing_time)}`
              : "No gate curfew"}
          </Rule>
          <Rule ok={listing.guest_policy !== "not_allowed"}>{guestRule(listing)}</Rule>
        </ul>
        {listing.house_rules ? (
          <p className="text-ink/90 mt-3 whitespace-pre-wrap">{listing.house_rules}</p>
        ) : null}
      </section>
    </>
  );
}
