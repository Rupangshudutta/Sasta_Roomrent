import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database.types";

/**
 * Referral reads (issue #42). Everything runs as the signed-in user, so RLS decides the rows:
 * people see their own code, rewards, payouts and (partners) leads; admins see everything.
 */

type Tables = Database["public"]["Tables"];
type Enums = Database["public"]["Enums"];

export type ReferralTotals = {
  pending: number;
  approved: number;
  paid: number;
  ownersReferred: number;
};

export type MyReward = Pick<
  Tables["referral_rewards"]["Row"],
  "id" | "owner_label" | "amount" | "status" | "source" | "review_note" | "created_at"
> & { property: { id: string; title: string } | null };

export type MyPayout = Pick<
  Tables["referral_payouts"]["Row"],
  "id" | "amount" | "reward_count" | "destination" | "reference" | "paid_at"
>;

export type MyLead = Pick<
  Tables["referral_leads"]["Row"],
  "id" | "owner_name" | "owner_phone" | "area" | "notes" | "status" | "admin_note" | "created_at"
>;

export type PartnerProfile = Pick<
  Tables["partner_profiles"]["Row"],
  "status" | "work_area" | "review_note" | "reviewed_at"
>;

const emptyTotals: ReferralTotals = { pending: 0, approved: 0, paid: 0, ownersReferred: 0 };

export const getMyReferralCode = cache(async (userId: string): Promise<string | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("referral_code")
    .eq("id", userId)
    .maybeSingle();
  if (error) console.error("referrals.code failed", { code: error.code });
  return data?.referral_code ?? null;
});

export const getMyReferralTotals = cache(async (): Promise<ReferralTotals> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_referral_totals").maybeSingle();
  if (error || !data) {
    if (error) console.error("referrals.totals failed", { code: error.code });
    return emptyTotals;
  }
  return {
    pending: Number(data.pending_amount),
    approved: Number(data.approved_amount),
    paid: Number(data.paid_amount),
    ownersReferred: Number(data.owners_referred),
  };
});

export const getMyRewards = cache(async (limit = 50): Promise<MyReward[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("referral_rewards")
    .select(
      "id, owner_label, amount, status, source, review_note, created_at, property:properties ( id, title )",
    )
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("referrals.rewards failed", { code: error.code });
    return [];
  }
  return (data ?? []) as unknown as MyReward[];
});

export const getMyPayouts = cache(async (limit = 50): Promise<MyPayout[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("referral_payouts")
    .select("id, amount, reward_count, destination, reference, paid_at")
    .order("paid_at", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("referrals.payouts failed", { code: error.code });
    return [];
  }
  return data ?? [];
});

export const getMyPartnerProfile = cache(async (userId: string): Promise<PartnerProfile | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("partner_profiles")
    .select("status, work_area, review_note, reviewed_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) console.error("referrals.partner failed", { code: error.code });
  return data ?? null;
});

export const getMyLeads = cache(
  async (page: number, pageSize: number): Promise<{ rows: MyLead[]; total: number }> => {
    const supabase = await createClient();
    const from = (page - 1) * pageSize;
    const { data, count, error } = await supabase
      .from("referral_leads")
      .select("id, owner_name, owner_phone, area, notes, status, admin_note, created_at", {
        count: "exact",
      })
      .order("created_at", { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) {
      console.error("referrals.leads failed", { code: error.code });
      return { rows: [], total: 0 };
    }
    return { rows: data ?? [], total: count ?? 0 };
  },
);

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------
type Person = {
  first_name: string;
  last_name: string;
  email?: string | null;
  phone: string | null;
  role?: Enums["user_role"];
};

export type AdminPartner = Tables["partner_profiles"]["Row"] & {
  person:
    (Person & { created_at: string; referral_code: string | null; is_active: boolean }) | null;
};

export type AdminReward = Tables["referral_rewards"]["Row"] & {
  referrer: Person | null;
  owner: Person | null;
  property: { id: string; title: string; status: Enums["listing_status"] } | null;
};

export type AdminLead = Tables["referral_leads"]["Row"] & { partner: Person | null };

export type AdminBalance = {
  recipient_id: string;
  first_name: string;
  last_name: string;
  role: Enums["user_role"];
  phone: string | null;
  approved_amount: number;
  approved_count: number;
  has_payout_details: boolean;
};

export type AdminPayout = Tables["referral_payouts"]["Row"] & { recipient: Person | null };

type Page<T> = { rows: T[]; total: number };

function range(page: number, pageSize: number) {
  const from = (page - 1) * pageSize;
  return [from, from + pageSize - 1] as const;
}

export const getAdminPartners = cache(
  async (status: Enums["partner_status"] | "all", page: number, pageSize: number) => {
    const supabase = await createClient();
    let query = supabase
      .from("partner_profiles")
      .select(
        "*, person:profiles!partner_profiles_user_id_fkey ( first_name, last_name, email, phone, created_at, referral_code, is_active )",
        { count: "exact" },
      )
      .order("created_at", { ascending: true })
      .range(...range(page, pageSize));
    if (status !== "all") query = query.eq("status", status);
    const { data, count, error } = await query;
    if (error) {
      console.error("referrals.adminPartners failed", { code: error.code });
      return { rows: [], total: 0 } satisfies Page<AdminPartner>;
    }
    return { rows: (data ?? []) as unknown as AdminPartner[], total: count ?? 0 };
  },
);

export const getAdminRewards = cache(
  async (status: Enums["referral_reward_status"] | "all", page: number, pageSize: number) => {
    const supabase = await createClient();
    let query = supabase
      .from("referral_rewards")
      .select(
        `*,
         referrer:profiles!referral_rewards_referrer_id_fkey ( first_name, last_name, phone, role ),
         owner:profiles!referral_rewards_referred_owner_id_fkey ( first_name, last_name, phone ),
         property:properties ( id, title, status )`,
        { count: "exact" },
      )
      .order("created_at", { ascending: status === "pending" })
      .range(...range(page, pageSize));
    if (status !== "all") query = query.eq("status", status);
    const { data, count, error } = await query;
    if (error) {
      console.error("referrals.adminRewards failed", { code: error.code });
      return { rows: [], total: 0 } satisfies Page<AdminReward>;
    }
    return { rows: (data ?? []) as unknown as AdminReward[], total: count ?? 0 };
  },
);

export const getAdminLeads = cache(
  async (status: Enums["referral_lead_status"] | "all", page: number, pageSize: number) => {
    const supabase = await createClient();
    let query = supabase
      .from("referral_leads")
      .select(
        "*, partner:profiles!referral_leads_partner_id_fkey ( first_name, last_name, phone )",
        { count: "exact" },
      )
      .order("created_at", { ascending: status === "submitted" })
      .range(...range(page, pageSize));
    if (status !== "all") query = query.eq("status", status);
    const { data, count, error } = await query;
    if (error) {
      console.error("referrals.adminLeads failed", { code: error.code });
      return { rows: [], total: 0 } satisfies Page<AdminLead>;
    }
    return { rows: (data ?? []) as unknown as AdminLead[], total: count ?? 0 };
  },
);

export const getAdminBalances = cache(async (): Promise<AdminBalance[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_referral_balances", { p_limit: 200 });
  if (error) {
    console.error("referrals.adminBalances failed", { code: error.code });
    return [];
  }
  return (data ?? []).map((row) => ({
    ...row,
    approved_amount: Number(row.approved_amount),
    approved_count: Number(row.approved_count),
  }));
});

export const getAdminRecentPayouts = cache(async (limit = 20): Promise<AdminPayout[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("referral_payouts")
    .select(
      "*, recipient:profiles!referral_payouts_recipient_id_fkey ( first_name, last_name, phone )",
    )
    .order("paid_at", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("referrals.adminPayouts failed", { code: error.code });
    return [];
  }
  return (data ?? []) as unknown as AdminPayout[];
});
