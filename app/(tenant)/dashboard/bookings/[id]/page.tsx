import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Alert } from "@/components/ui/alert";
import { BookingDetail } from "@/features/bookings/components/booking-detail";
import { getPlatformSettings } from "@/features/catalog/queries";
import { PaymentPanel } from "@/features/payments/components/payment-panel";
import { getPaymentsForBooking } from "@/features/payments/queries";
import { getWallet } from "@/features/wallet/queries";
import { walletUseForToken } from "@/features/wallet/schema";
import { paymentsAvailableNow } from "@/lib/payments/registry";
import { getBookingById, getBookingContacts, getPartyNames } from "@/features/bookings/queries";

export const metadata: Metadata = { title: "Booking request" };

export default async function TenantBookingDetailPage({
  params,
  searchParams,
}: PageProps<"/dashboard/bookings/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const booking = await getBookingById(id);
  if (!booking) notFound();
  const [names, contacts, payments, settings, paymentsOn, wallet] = await Promise.all([
    getPartyNames([booking.id]),
    getBookingContacts(booking.id),
    getPaymentsForBooking(booking.id),
    getPlatformSettings(),
    paymentsAvailableNow(),
    getWallet(booking.tenant_id),
  ]);
  // An open order of this booking that holds wallet money gives it back if paid again.
  const heldHere = payments
    .filter((p) => p.status === "created" && p.wallet_state === "held")
    .reduce((sum, p) => sum + Number(p.wallet_amount), 0);
  const walletAvailable = walletUseForToken({
    balance: Number(wallet.balance) + heldHere,
    cap: Number(settings.wallet_seeker_spend_cap),
    tokenAmount: Number(settings.booking_token_amount),
    enabled: settings.wallet_enabled,
    frozen: wallet.is_frozen,
  });

  return (
    <section className="space-y-6">
      <div>
        <Link href="/dashboard/bookings" className="text-muted hover:text-ink text-sm">
          ← My requests
        </Link>
        <h1 className="mt-1 text-2xl font-bold">Booking request</h1>
      </div>
      {query.requested === "1" ? (
        <Alert tone="success" title="Request sent">
          The owner has been notified. You will get an email and an in-app notification when they
          respond; most owners reply within a day.
        </Alert>
      ) : null}
      {query.reviewed === "1" ? (
        <Alert tone="success">Thanks! Your review is live on the listing.</Alert>
      ) : null}
      <BookingDetail
        booking={booking}
        names={names.get(booking.id)}
        contacts={contacts}
        audience="tenant"
      />
      <PaymentPanel
        bookingId={booking.id}
        bookingStatus={booking.status}
        audience="tenant"
        payments={payments}
        paymentsEnabled={paymentsOn}
        tokenAmount={Number(settings.booking_token_amount)}
        walletAvailable={walletAvailable}
      />
    </section>
  );
}
