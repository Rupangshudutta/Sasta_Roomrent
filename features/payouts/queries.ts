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
  | "gross_amount"
  | "commission_rate"
  | "commission_amount"
  | "bucket"
  | "booking_status"
  | "payment_status"
> & {
  payment_id: string;
  booking_id: string;
  owner_id: string;
  /** What the owner gets: the token less Sasta Room's commission. */
  amount: number;
  /** The whole token, wallet part included. */
  gross_amount: number;
  /** Percentage fixed when the token was paid. */
  commission_rate: number;
  commission_amount: number;
  bucket: TokenBucket;
  booking_status: NonNullable<EarningRow["booking_status"]>;
  payment_status: NonNullable<EarningRow["payment_status"]>;
};
type BucketTotal = { count: number; amount: number; gross: number; commission: number };
export type TokenTotals = Record<TokenBucket, BucketTotal>;

const zero = (): BucketTotal => ({ count: 0, amount: 0, gross: 0, commission: 0 });
const emptyTotals = (): TokenTotals => ({
  due: zero(),
  on_hold: zero(),
  review: zero(),
  sent: zero(),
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
      totals[row.bucket] = {
        count: Number(row.n),
        amount: Number(row.total),
        gross: Number(row.gross),
        commission: Number(row.commission),
      };
  }
  return totals;
});

const earningColumns =
  "payment_id, booking_id, owner_id, property_id, property_title, amount, gross_amount, commission_rate, commission_amount, payment_status, paid_at, booking_status, bucket, reference, method, destination, note, sent_at" as const;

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
    return {
      rows: (data ?? []).map((row) => ({
        ...row,
        amount: Number(row.amount),
        gross_amount: Number(row.gross_amount),
        commission_rate: Number(row.commission_rate),
        commission_amount: Number(row.commission_amount),
      })) as TokenEarning[],
      total: count ?? 0,
    };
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

// ---------------------------------------------------------------------------
// Commission per owner (issue #61)
// ---------------------------------------------------------------------------

export type OwnerCommission = {
  owner_id: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  email: string | null;
  /** Set for this owner by an admin; null means the platform default applies. */
  custom_rate: number | null;
  /** The rate their next paid token gets. */
  rate: number;
  note: string | null;
  updated_at: string | null;
  live_listings: number;
  pending_listings: number;
};

/** Admin: owners with the rate their next paid token gets, searchable by name, phone or email. */
export const getOwnerCommissions = cache(
  async (
    search: string,
    onlyCustom: boolean,
    page: number,
    pageSize: number,
  ): Promise<{ rows: OwnerCommission[]; total: number }> => {
    const supabase = await createClient();
    const from = (page - 1) * pageSize;
    let query = supabase
      .from("owner_commissions")
      .select(
        "owner_id, first_name, last_name, phone, email, custom_rate, rate, note, updated_at, live_listings, pending_listings",
        {
          count: "exact",
        },
      );
    const term = search
      .trim()
      .toLowerCase()
      .replace(/[%*,()\\]/g, "");
    if (term) query = query.ilike("search", `%${term}%`);
    if (onlyCustom) query = query.not("custom_rate", "is", null);
    const { data, count, error } = await query
      .order("first_name")
      .order("last_name")
      .range(from, from + pageSize - 1);
    if (error) {
      console.error("payouts.ownerCommissions failed", { code: error.code });
      return { rows: [], total: 0 };
    }
    return {
      rows: (data ?? []).map((r) => ({
        ...r,
        custom_rate: r.custom_rate === null ? null : Number(r.custom_rate),
        rate: Number(r.rate),
        live_listings: Number(r.live_listings),
        pending_listings: Number(r.pending_listings),
      })) as OwnerCommission[],
      total: count ?? 0,
    };
  },
);

/** The signed-in owner's rate for their next paid token (own rate or the platform default). */
export const getMyCommissionRate = cache(async (ownerId: string): Promise<number | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("owner_commissions")
    .select("rate")
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error) {
    console.error("payouts.myCommission failed", { code: error.code });
    return null;
  }
  return data ? Number(data.rate) : null;
});

/** Admin: one owner's commission (own rate or the default), for the listing review page. */
export const getOwnerCommission = cache(
  async (ownerId: string): Promise<OwnerCommission | null> => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("owner_commissions")
      .select(
        "owner_id, first_name, last_name, phone, email, custom_rate, rate, note, updated_at, live_listings, pending_listings",
      )
      .eq("owner_id", ownerId)
      .maybeSingle();
    if (error) {
      console.error("payouts.ownerCommission failed", { code: error.code });
      return null;
    }
    if (!data) return null;
    return {
      ...data,
      custom_rate: data.custom_rate === null ? null : Number(data.custom_rate),
      rate: Number(data.rate),
      live_listings: Number(data.live_listings),
      pending_listings: Number(data.pending_listings),
    } as OwnerCommission;
  },
);
