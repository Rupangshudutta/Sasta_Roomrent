import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database.types";

/**
 * Reads run as the signed-in user under RLS (owner reads own, admins read all). The column
 * list is explicit on purpose: `bank_account_ciphertext` is not granted to API roles, so a
 * `select *` would fail with "permission denied".
 */
const columns =
  "owner_id, method, account_holder_name, bank_account_last4, bank_ifsc, upi_vpa, verification_status, verified_name, verification_note, verified_at, updated_at" as const;

type Row = Database["public"]["Tables"]["owner_payout_accounts"]["Row"];
export type PayoutAccount = Omit<Row, "bank_account_ciphertext" | "created_at">;
export type AdminPayoutAccount = PayoutAccount & {
  owner: {
    first_name: string;
    last_name: string;
    email: string | null;
    phone: string | null;
  } | null;
};

export const getMyPayoutAccount = cache(async (ownerId: string): Promise<PayoutAccount | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("owner_payout_accounts")
    .select(columns)
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error) {
    console.error("payouts.getMine failed", { code: error.code });
    return null;
  }
  return data;
});

export const getAdminPayoutAccounts = cache(
  async (
    page: number,
    pageSize: number,
  ): Promise<{ rows: AdminPayoutAccount[]; total: number }> => {
    const supabase = await createClient();
    const from = (page - 1) * pageSize;
    const { data, count, error } = await supabase
      .from("owner_payout_accounts")
      .select(
        `${columns}, owner:profiles!owner_payout_accounts_owner_id_fkey ( first_name, last_name, email, phone )`,
        { count: "exact" },
      )
      .order("updated_at", { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) {
      console.error("payouts.getAdmin failed", { code: error.code });
      return { rows: [], total: 0 };
    }
    return { rows: (data ?? []) as unknown as AdminPayoutAccount[], total: count ?? 0 };
  },
);

// ---------------------------------------------------------------------------
// Booking-token payouts to owners (issue #61, migration 0039)
// ---------------------------------------------------------------------------

export const TOKEN_BUCKETS = ["due", "on_hold", "review", "sent"] as const;
export type TokenBucket = (typeof TOKEN_BUCKETS)[number];

export function isTokenBucket(value: unknown): value is TokenBucket {
  return typeof value === "string" && (TOKEN_BUCKETS as readonly string[]).includes(value);
}

type EarningRow = Database["public"]["Views"]["owner_token_earnings"]["Row"];
/** A view row; Postgres marks every view column nullable, these never are. */
export type TokenEarning = Omit<
  EarningRow,
  | "payment_id"
  | "booking_id"
  | "owner_id"
  | "amount"
  | "bucket"
  | "booking_status"
  | "payment_status"
> & {
  payment_id: string;
  booking_id: string;
  owner_id: string;
  amount: number;
  bucket: TokenBucket;
  booking_status: NonNullable<EarningRow["booking_status"]>;
  payment_status: NonNullable<EarningRow["payment_status"]>;
};
export type TokenTotals = Record<TokenBucket, { count: number; amount: number }>;

const emptyTotals = (): TokenTotals => ({
  due: { count: 0, amount: 0 },
  on_hold: { count: 0, amount: 0 },
  review: { count: 0, amount: 0 },
  sent: { count: 0, amount: 0 },
});

/** Count and sum per bucket, in Postgres (rows the caller may see under RLS). */
export const getTokenTotals = cache(async (): Promise<TokenTotals> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("owner_token_totals");
  const totals = emptyTotals();
  if (error) {
    console.error("payouts.tokenTotals failed", { code: error.code });
    return totals;
  }
  for (const row of data ?? []) {
    if (isTokenBucket(row.bucket))
      totals[row.bucket] = { count: Number(row.n), amount: Number(row.total) };
  }
  return totals;
});

const earningColumns =
  "payment_id, booking_id, owner_id, property_id, property_title, amount, payment_status, paid_at, booking_status, bucket, reference, method, destination, note, sent_at" as const;

/** One page of paid tokens in a bucket. Owners see their own, admins everyone's (RLS). */
export const getTokenEarnings = cache(
  async (
    bucket: TokenBucket | "all",
    page: number,
    pageSize: number,
  ): Promise<{ rows: TokenEarning[]; total: number }> => {
    const supabase = await createClient();
    const from = (page - 1) * pageSize;
    let query = supabase.from("owner_token_earnings").select(earningColumns, { count: "exact" });
    if (bucket !== "all") query = query.eq("bucket", bucket);
    const { data, count, error } = await query
      .order(bucket === "sent" ? "sent_at" : "paid_at", { ascending: bucket !== "sent" })
      .range(from, from + pageSize - 1);
    if (error) {
      console.error("payouts.tokenEarnings failed", { code: error.code });
      return { rows: [], total: 0 };
    }
    return { rows: (data ?? []) as TokenEarning[], total: count ?? 0 };
  },
);

export type PayeeInfo = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  account: PayoutAccount | null;
};

/** Names and payout details of the owners on one admin page of tokens (admin only, RLS). */
export async function getPayees(ownerIds: string[]): Promise<Map<string, PayeeInfo>> {
  const ids = [...new Set(ownerIds)];
  const result = new Map<string, PayeeInfo>();
  if (ids.length === 0) return result;
  const supabase = await createClient();
  const [people, accounts] = await Promise.all([
    supabase.from("profiles").select("id, first_name, last_name, phone, email").in("id", ids),
    supabase.from("owner_payout_accounts").select(columns).in("owner_id", ids),
  ]);
  if (people.error || accounts.error)
    console.error("payouts.payees failed", {
      code: people.error?.code ?? accounts.error?.code,
    });
  const byOwner = new Map((accounts.data ?? []).map((a) => [a.owner_id, a]));
  for (const p of people.data ?? []) {
    result.set(p.id, {
      id: p.id,
      name: `${p.first_name} ${p.last_name}`.trim(),
      phone: p.phone,
      email: p.email,
      account: byOwner.get(p.id) ?? null,
    });
  }
  return result;
}
