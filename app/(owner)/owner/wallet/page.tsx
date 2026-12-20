import type { Metadata, Route } from "next";
import { z } from "zod";

import { WalletSection } from "@/features/wallet/components/wallet-section";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Wallet" };

const pageSchema = z.coerce.number().int().min(1).catch(1);

export default async function OwnerWalletPage({ searchParams }: PageProps<"/owner/wallet">) {
  const user = await getCurrentUser();
  if (!user) return null;
  const page = pageSchema.parse((await searchParams).page);
  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Wallet</h1>
        <p className="text-muted text-sm">
          Referral rewards land here once our team approves them.
        </p>
      </div>
      <WalletSection
        userId={user.id}
        role={user.role}
        page={page}
        makeHref={(p) => `/owner/wallet?page=${p}` as Route}
        payoutDetailsHref="/owner/payouts"
      />
    </section>
  );
}
