import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database.types";

/**
 * Wallet reads (issue #46). Everything runs as the signed-in user, so RLS decides the rows:
 * people see their own wallet, ledger and withdrawals; admins see everyone's. Totals come from
 * Postgres aggregates, never from summing rows here (the Data API stops at 1,000 rows).
 */

type Tables = Database["public"]["Tables"];
type Enums = Database["public"]["Enums"];

export type WalletRow = Pick<
  Tables["wallets"]["Row"],
  "user_id" | "balance" | "is_frozen" | "frozen_reason" | "frozen_at"
>;
export type WalletEntry = Pick<
  Tables["wallet_entries"]["Row"],
  "id" | "kind" | "amount" | "balance_after" | "note" | "created_at"
>;
export type WalletWithdrawal = Pick<
  Tables["wallet_withdrawals"]["Row"],
  | "id"
  | "amount"
  | "status"
  | "destination"
  | "reference"
  | "review_note"
  | "requested_at"
  | "reviewed_at"
>;

type Page<T> = { rows: T[]; total: number };

const emptyWallet = (userId: string): WalletRow => ({
  user_id: userId,
  balance: 0,
  is_frozen: false,
  frozen_reason: null,
  frozen_at: null,
});

function range(page: number, pageSize: number) {
  const from = (page - 1) * pageSize;
  return [from, from + pageSize - 1] as const;
}

/** A wallet row is created on its first money movement, so "none yet" reads as zero. */
export const getWallet = cache(async (userId: string): Promise<WalletRow> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("wallets")
    .select("user_id, balance, is_frozen, frozen_reason, frozen_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) console.error("wallet.get failed", { code: error.code });
  return data ? { ...data, balance: Number(data.balance) } : emptyWallet(userId);
});

export const getWalletEntries = cache(
  async (userId: string, page: number, pageSize: number): Promise<Page<WalletEntry>> => {
    const supabase = await createClient();
    const { data, count, error } = await supabase
      .from("wallet_entries")
      .select("id, kind, amount, balance_after, note, created_at", { count: "exact" })
      .eq("user_id", userId)
      .order("id", { ascending: false })
      .range(...range(page, pageSize));
    if (error) {
      console.error("wallet.entries failed", { code: error.code });
      return { rows: [], total: 0 };
    }
    return { rows: data ?? [], total: count ?? 0 };
  },
);

export const getWithdrawals = cache(
  async (userId: string, limit = 20): Promise<WalletWithdrawal[]> => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("wallet_withdrawals")
      .select("id, amount, status, destination, reference, review_note, requested_at, reviewed_at")
      .eq("user_id", userId)
      .order("requested_at", { ascending: false })
      .limit(limit);
    if (error) {
      console.error("wallet.withdrawals failed", { code: error.code });
      return [];
    }
    return data ?? [];
  },
);

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------
type Person = {
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  role: Enums["user_role"];
};

export type AdminWalletTotals = {
  totalBalance: number;
  walletsWithBalance: number;
  frozenWallets: number;
  openWithdrawals: number;
  openWithdrawalAmount: number;
  paidWithdrawalAmount: number;
  spentOnBookings: number;
};

export type AdminWithdrawal = Tables["wallet_withdrawals"]["Row"] & { person: Person | null };
export type AdminWallet = Tables["wallets"]["Row"] & { person: Person | null };

const personColumns = "first_name, last_name, email, phone, role";

export const getAdminWalletTotals = cache(async (): Promise<AdminWalletTotals> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_wallet_totals").maybeSingle();
  if (error || !data) {
    if (error) console.error("wallet.adminTotals failed", { code: error.code });
    return {
      totalBalance: 0,
      walletsWithBalance: 0,
      frozenWallets: 0,
      openWithdrawals: 0,
      openWithdrawalAmount: 0,
      paidWithdrawalAmount: 0,
      spentOnBookings: 0,
    };
  }
  return {
    totalBalance: Number(data.total_balance),
    walletsWithBalance: Number(data.wallets_with_balance),
    frozenWallets: Number(data.frozen_wallets),
    openWithdrawals: Number(data.open_withdrawals),
    openWithdrawalAmount: Number(data.open_withdrawal_amount),
    paidWithdrawalAmount: Number(data.paid_withdrawal_amount),
    spentOnBookings: Number(data.spent_on_bookings),
  };
});

export const getAdminWithdrawals = cache(
  async (
    status: Enums["wallet_withdrawal_status"] | "all",
    page: number,
    pageSize: number,
  ): Promise<Page<AdminWithdrawal>> => {
    const supabase = await createClient();
    let query = supabase
      .from("wallet_withdrawals")
      .select(`*, person:profiles!wallet_withdrawals_user_id_fkey ( ${personColumns} )`, {
        count: "exact",
      })
      // Oldest request first while it waits, newest first in the history tabs.
      .order("requested_at", { ascending: status === "requested" })
      .range(...range(page, pageSize));
    if (status !== "all") query = query.eq("status", status);
    const { data, count, error } = await query;
    if (error) {
      console.error("wallet.adminWithdrawals failed", { code: error.code });
      return { rows: [], total: 0 };
    }
    return { rows: (data ?? []) as unknown as AdminWithdrawal[], total: count ?? 0 };
  },
);

/** PostgREST `or()` filters are comma/paren delimited; strip characters that would break them. */
function escapeLike(value: string): string {
  return value.replace(/[%_,().\\]/g, " ").trim();
}

/** Wallets by balance, largest first. A search matches the person's name, email or mobile. */
export const getAdminWallets = cache(
  async (q: string, page: number, pageSize: number): Promise<Page<AdminWallet>> => {
    const supabase = await createClient();
    let ids: string[] | null = null;
    const like = escapeLike(q);
    if (like) {
      const { data: people, error } = await supabase
        .from("profiles")
        .select("id")
        .or(
          `first_name.ilike.%${like}%,last_name.ilike.%${like}%,email.ilike.%${like}%,phone.ilike.%${like}%`,
        )
        .limit(100);
      if (error) {
        console.error("wallet.adminSearch failed", { code: error.code });
        return { rows: [], total: 0 };
      }
      ids = (people ?? []).map((p) => p.id);
      if (ids.length === 0) return { rows: [], total: 0 };
    }
    let query = supabase
      .from("wallets")
      .select(`*, person:profiles!wallets_user_id_fkey ( ${personColumns} )`, { count: "exact" })
      .order("balance", { ascending: false })
      .order("user_id")
      .range(...range(page, pageSize));
    if (ids) query = query.in("user_id", ids);
    const { data, count, error } = await query;
    if (error) {
      console.error("wallet.adminWallets failed", { code: error.code });
      return { rows: [], total: 0 };
    }
    return { rows: (data ?? []) as unknown as AdminWallet[], total: count ?? 0 };
  },
);

export const getAdminPerson = cache(async (userId: string): Promise<Person | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select(personColumns)
    .eq("id", userId)
    .maybeSingle();
  if (error) console.error("wallet.adminPerson failed", { code: error.code });
  return data ?? null;
});
