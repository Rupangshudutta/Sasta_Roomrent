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
