"use server";

import { revalidatePath } from "next/cache";

import { getBookingById } from "@/features/bookings/queries";
import { getPlatformSettings } from "@/features/catalog/queries";
import { walletUseForToken } from "@/features/wallet/schema";
import { fail, fromZodError, ok, type ActionResult } from "@/lib/actions/result";
import { getCurrentUser } from "@/lib/auth/session";
import { invalidateSharedCache } from "@/lib/cache/shared-cache";
import { publicEnv } from "@/lib/config/public-env";
import { serverEnv } from "@/lib/config/server-env";
import { logger } from "@/lib/logging/logger";
import { ZOHO_SESSION_SECONDS } from "@/lib/payments/gateways/zoho";
import { parseCheckout, reconcilePayment, type ReconcileRow } from "@/lib/payments/reconcile";
import {
  getActiveGatewayId,
  getGateway,
  isGatewayConfigured,
  missingGatewayKeys,
  paymentsAvailableNow,
} from "@/lib/payments/registry";
import {
  gatewayLabels,
  isGatewayId,
  newOrderReference,
  type CheckoutHandle,
  type ClientCheckout,
  type GatewayId,
} from "@/lib/payments/types";
import { checkRateLimit, rateLimitedMessage, rateLimitRules } from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { PUBLIC_DATA_TAG } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";

import {
  checkPaymentSchema,
  createOrderSchema,
  paymentGatewaySchema,
  paymentsSwitchSchema,
} from "./schema";

/**
 * Booking token flow (switched on by an admin, issue #61), the same for every gateway:
 *  1. createBookingTokenOrderAction: the tenant of an ACCEPTED booking asks to pay. We write
 *     the `payments` row first (status=created, the admin's chosen gateway), then open the
 *     order at the gateway and store the browser handle (session id / UPI link / QR).
 *  2. The browser runs that gateway's checkout (UPI app or QR, Cashfree SDK, Zoho widget).
 *  3. checkPaymentStatusAction: the browser asks us to check; we ask the GATEWAY's API.
 *  4. Webhooks (app/api/payments/webhook/[gateway]) trigger the same check independently.
 *  Only lib/payments/reconcile.ts changes a status, always from the gateway's own answer.
 */
export type CreateOrderData = {
  paymentId: string;
  gateway: GatewayId;
  /** What the gateway charges: the token minus the wallet part. */
  amount: number;
  walletAmount: number;
  description: string;
  checkout: ClientCheckout;
  prefill: { name: string; email: string; phone: string };
};

type PaymentStatusValue = ReconcileRow["status"];

function revalidatePayment(bookingId: string) {
  revalidatePath(`/dashboard/bookings/${bookingId}`);
  revalidatePath(`/owner/bookings/${bookingId}`);
  revalidatePath("/dashboard/payments");
  revalidatePath("/admin/payments");
}

/** Zoho sessions end after 15 minutes; leave a 2-minute margin for the customer to finish. */
function zohoSessionExpired(handle: CheckoutHandle): boolean {
  if (handle.kind !== "zoho") return false;
  return Date.now() - Date.parse(handle.createdAt) > (ZOHO_SESSION_SECONDS - 120) * 1000;
}

function handleFits(handle: CheckoutHandle, device: "mobile" | "desktop"): boolean {
  if (handle.kind === "paysharp_intent") return device === "mobile";
  if (handle.kind === "paysharp_qr") return device === "desktop";
  return !zohoSessionExpired(handle);
}

function toClient(handle: CheckoutHandle): ClientCheckout {
  if (handle.kind !== "zoho") return handle;
  return {
    ...handle,
    accountId: serverEnv.ZOHO_PAYMENTS_ACCOUNT_ID ?? "",
    apiKey: serverEnv.ZOHO_PAYMENTS_API_KEY ?? "",
    testMode: serverEnv.ZOHO_PAYMENTS_TEST_MODE,
  };
}

export async function createBookingTokenOrderAction(input: {
  bookingId: string;
  device: "mobile" | "desktop";
  useWallet?: boolean;
}): Promise<ActionResult<CreateOrderData>> {
  if (!(await paymentsAvailableNow()))
    return fail("forbidden", "Online payments are not available yet.");
  const parsed = createOrderSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { bookingId, device, useWallet } = parsed.data;

  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  // Each call can open an order at the gateway; cap it so a stuck client cannot mint hundreds.
  if (!(await checkRateLimit(rateLimitRules.paymentOrder, user.id)))
    return fail("rate_limited", rateLimitedMessage);

  const booking = await getBookingById(bookingId);
  if (!booking || booking.tenant_id !== user.id) return fail("not_found", "Booking not found.");
  if (booking.status !== "accepted")
    return fail("forbidden", "The booking token can be paid once the owner has accepted.");
  if (!user.phone)
    return fail("validation", "Add your mobile number in your profile before paying.");

  const settings = await getPlatformSettings();
  const tokenAmount = Number(settings.booking_token_amount);
  if (!(tokenAmount > 0))
    return fail("forbidden", "No booking token is required for this platform.");
  const admin = createAdminClient();

  let gateway: GatewayId;
  try {
    gateway = await getActiveGatewayId();
  } catch {
    return fail("upstream", "Could not start the payment. Please try again in a moment.");
  }
  if (!isGatewayConfigured(gateway)) {
    logger.error("payments.active_gateway_not_configured", { gateway });
    return fail("forbidden", "Online payments are paused right now. Please try again later.");
  }

  const description = `Booking token · ${booking.property?.title ?? "Sasta Room"}`;
  const prefill = {
    name: `${user.firstName} ${user.lastName}`.trim(),
    email: user.email ?? "",
    phone: user.phone,
  };
  const { data: existing, error: readError } = await admin
    .from("payments")
    .select(
      "id, booking_id, purpose, gateway, gateway_order_id, gateway_payment_id, status, checkout, amount, wallet_amount, wallet_state",
    )
    .eq("booking_id", bookingId)
    .eq("purpose", "booking_token")
    .in("status", ["paid", "created"])
    .order("created_at", { ascending: false });
  if (readError) return fail("upstream", "Could not start the payment. Please try again.");
  if (existing?.some((p) => p.status === "paid"))
    return fail("conflict", "The booking token for this request is already paid.");

  // Wallet part (issue #46). Money held by this booking's own open order counts as available:
  // that order is reused, or retired (which gives it back) before the new one is written. The
  // database checks the cap, the balance and the sum again, under a lock on the wallet.
  const open = existing?.find((p) => p.status === "created");
  let walletAmount = 0;
  if (useWallet) {
    const { data: wallet, error: walletError } = await admin
      .from("wallets")
      .select("balance, is_frozen")
      .eq("user_id", user.id)
      .maybeSingle();
    if (walletError) return fail("upstream", "Could not read your wallet. Please try again.");
    const heldHere = open?.wallet_state === "held" ? Number(open.wallet_amount) : 0;
    walletAmount = walletUseForToken({
      balance: Number(wallet?.balance ?? 0) + heldHere,
      cap: Number(settings.wallet_seeker_spend_cap),
      tokenAmount,
      enabled: settings.wallet_enabled,
      frozen: wallet?.is_frozen ?? false,
    });
  }
  const amount = Math.round((tokenAmount - walletAmount) * 100) / 100;

  // One open order per booking (payments_one_open_order_idx), so a second tab or a double
  // click reuses it instead of opening a second chargeable order. Check it with its gateway
  // first: it may have been paid a moment ago.
  if (open) {
    let outcome;
    try {
      outcome = await reconcilePayment(open);
    } catch (error) {
      logger.error("payments.createOrder reconcile_open_failed", {
        gateway: open.gateway,
        code:
          (error as { code?: string }).code ?? (error instanceof Error ? error.message : "unknown"),
      });
      // Could not read the old order: refuse rather than risk a second charge.
      return fail("upstream", "Could not start the payment. Please try again in a moment.");
    }
    if (outcome !== "created" && outcome !== "failed") {
      revalidatePayment(bookingId);
      return fail("conflict", "Your payment is confirmed. Refresh this page.");
    }
    if (outcome === "created") {
      const handle = parseCheckout(open.checkout);
      if (
        open.gateway === gateway &&
        handle &&
        Number(open.amount) === amount &&
        Number(open.wallet_amount) === walletAmount &&
        handleFits(handle, device)
      )
        return ok({
          paymentId: open.id,
          gateway,
          amount,
          walletAmount,
          description,
          checkout: toClient(handle),
          prefill,
        });
      // Different gateway, device, amount or wallet choice, or an expired session: retire it
      // (its wallet part goes back, migration 0036). If it is still paid later, its webhook
      // records the payment (failed -> paid is allowed) and a second token for the same booking
      // is flagged for refund.
      await admin
        .from("payments")
        .update({ status: "failed", failure_reason: "Superseded by a new payment attempt" })
        .eq("id", open.id)
        .eq("status", "created");
    }
  }

  const orderRef = newOrderReference();
  const siteUrl = publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "");
  const { data: row, error: insertError } = await admin
    .from("payments")
    .insert({
      booking_id: bookingId,
      payer_id: user.id,
      payee_id: booking.owner_id,
      purpose: "booking_token",
      amount,
      wallet_amount: walletAmount,
      gateway,
      gateway_order_id: orderRef,
      status: "created",
    })
    .select("id")
    .single();
  if (insertError?.code === "23505")
    return fail("conflict", "A payment for this booking is already open. Please try again.");
  if (walletAmount > 0 && (insertError?.code === "23514" || insertError?.code === "42501"))
    // Balance, cap or hold changed since the page loaded (another tab, an admin): say so.
    return fail(
      "conflict",
      "Your wallet balance changed. Refresh the page and try again, or pay without the wallet.",
    );
  if (insertError || !row) {
    logger.error("payments.createOrder insert_failed", { code: insertError?.code ?? "no_row" });
    return fail("upstream", "Could not start the payment. Please try again.");
  }

  let handle: CheckoutHandle;
  try {
    handle = await getGateway(gateway).createOrder({
      orderRef,
      amountInr: amount,
      description,
      customer: {
        id: user.id,
        name: prefill.name || "Sasta Room tenant",
        email: user.email,
        phone: user.phone,
      },
      device,
      notifyUrl: `${siteUrl}/api/payments/webhook/${gateway}`,
      returnUrl: `${siteUrl}/dashboard/bookings/${bookingId}`,
    });
  } catch (error) {
    logger.error("payments.createOrder gateway_failed", {
      gateway,
      status: (error as { status?: number }).status ?? null,
      code: (error as { gatewayCode?: string | null }).gatewayCode ?? null,
    });
    await admin
      .from("payments")
      .update({ status: "failed", failure_reason: "Could not open the payment with the gateway" })
      .eq("id", row.id)
      .eq("status", "created");
    return fail(
      "upstream",
      `${gatewayLabels[gateway]} could not start the payment. Please try again in a moment.`,
    );
  }

  const { error: saveError } = await admin
    .from("payments")
    .update({ checkout: handle })
    .eq("id", row.id);
  if (saveError) logger.warn("payments.createOrder save_checkout_failed", { code: saveError.code });

  return ok({
    paymentId: row.id,
    gateway,
    amount,
    walletAmount,
    description,
    checkout: toClient(handle),
    prefill,
  });
}

async function bookingTokenPaid(bookingId: string): Promise<boolean> {
  const { count } = await createAdminClient()
    .from("payments")
    .select("id", { count: "exact", head: true })
    .eq("booking_id", bookingId)
    .eq("purpose", "booking_token")
    .eq("status", "paid");
  return (count ?? 0) > 0;
}

/** The browser's "did it go through?" check. The answer comes from the gateway's API. */
export async function checkPaymentStatusAction(input: {
  paymentId: string;
}): Promise<ActionResult<{ status: PaymentStatusValue }>> {
  // Not gated by the admin switch: an order opened before payments were switched off must
  // still be confirmed for the tenant. The payment's own gateway needs its keys.
  const parsed = checkPaymentSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (!(await checkRateLimit(rateLimitRules.paymentStatus, user.id)))
    return fail("rate_limited", rateLimitedMessage);

  const { data: payment } = await createAdminClient()
    .from("payments")
    .select(
      "id, booking_id, purpose, gateway, gateway_order_id, gateway_payment_id, status, checkout, payer_id",
    )
    .eq("id", parsed.data.paymentId)
    .maybeSingle();
  if (!payment || payment.payer_id !== user.id) return fail("not_found", "Payment not found.");
  if (!isGatewayId(payment.gateway) || !isGatewayConfigured(payment.gateway))
    return fail("upstream", "Could not check the payment just now. Please try again later.");
  if (payment.status === "failed" && (await bookingTokenPaid(payment.booking_id)))
    // This order was closed because another one for the booking was paid (a second tab or
    // device). For the tenant the token is paid, so say that rather than "failed".
    return ok({ status: "paid" }, "Payment confirmed. Thank you!");
  if (payment.status !== "created") return ok({ status: payment.status });

  let outcome;
  try {
    outcome = await reconcilePayment(payment);
  } catch (error) {
    logger.warn("payments.check failed", {
      gateway: payment.gateway,
      code: (error as { code?: string }).code ?? (error instanceof Error ? error.name : "unknown"),
    });
    return fail(
      "upstream",
      "Could not check the payment just now. If money was deducted it will be confirmed automatically.",
    );
  }
  const status: PaymentStatusValue =
    outcome === "duplicate_payment_needs_refund" ? "created" : outcome;
  if (status !== "created") revalidatePayment(payment.booking_id);
  if (status === "paid") return ok({ status }, "Payment confirmed. Thank you!");
  if (status === "failed")
    return ok({ status }, "The payment did not go through. You can try again.");
  return ok({ status });
}

/** Admin: which gateway new orders use. Postgres RLS also limits the update to admins. */
export async function setPaymentGatewayAction(
  _prev: ActionResult<{ gateway: GatewayId }> | undefined,
  formData: FormData,
): Promise<ActionResult<{ gateway: GatewayId }>> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (user.role !== "admin") return fail("forbidden", "Admins only.");
  const parsed = paymentGatewaySchema.safeParse({ gateway: formData.get("gateway") });
  if (!parsed.success) return fromZodError(parsed.error);
  const { gateway } = parsed.data;
  if (!isGatewayConfigured(gateway))
    return fail(
      "validation",
      `${gatewayLabels[gateway]} is missing its keys on the server. Add them first, then switch.`,
    );

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("platform_settings")
    .update({ payment_gateway: gateway })
    .eq("id", 1)
    .select("payment_gateway");
  if (error || !data?.length) {
    logger.error("payments.set_gateway failed", { code: error?.code ?? "no_row" });
    return fail("upstream", "Could not save the payment gateway. Please try again.");
  }
  await createAdminClient().from("audit_log").insert({
    actor_id: user.id,
    action: "payments.set_gateway",
    entity: "platform_settings",
    entity_id: "1",
    details: { gateway },
  });
  invalidateSharedCache(PUBLIC_DATA_TAG);
  revalidatePath("/admin/payments");
  return ok({ gateway }, `New payments now use ${gatewayLabels[gateway]}.`);
}

/**
 * Admin: switch online payments on or off (platform_settings.payments_enabled, issue #61).
 * Off stops new orders at once; orders already open are still confirmed. On is refused while
 * the chosen gateway has no keys, and the message names the missing ones.
 */
export async function setPaymentsEnabledAction(
  _prev: ActionResult<{ enabled: boolean }> | undefined,
  formData: FormData,
): Promise<ActionResult<{ enabled: boolean }>> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthenticated", "Please sign in again.");
  if (user.role !== "admin") return fail("forbidden", "Admins only.");
  const parsed = paymentsSwitchSchema.safeParse({ enabled: formData.get("enabled") });
  if (!parsed.success) return fromZodError(parsed.error);
  const { enabled } = parsed.data;

  if (enabled) {
    let gateway: GatewayId;
    try {
      gateway = await getActiveGatewayId();
    } catch {
      return fail("upstream", "Could not read the payment settings. Please try again.");
    }
    if (!isGatewayConfigured(gateway))
      return fail(
        "validation",
        `${gatewayLabels[gateway]} is missing ${missingGatewayKeys(gateway).join(", ")} on the server. Add them as Worker secrets first, then switch payments on.`,
      );
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("platform_settings")
    .update({ payments_enabled: enabled })
    .eq("id", 1)
    .select("payments_enabled");
  if (error || !data?.length) {
    logger.error("payments.set_enabled failed", { code: error?.code ?? "no_row" });
    return fail("upstream", "Could not save the switch. Please try again.");
  }
  await createAdminClient().from("audit_log").insert({
    actor_id: user.id,
    action: "payments.set_enabled",
    entity: "platform_settings",
    entity_id: "1",
    details: { enabled },
  });
  invalidateSharedCache(PUBLIC_DATA_TAG);
  revalidatePath("/admin/payments");
  revalidatePath("/dashboard/bookings", "layout");
  revalidatePath("/owner/bookings", "layout");
  return ok(
    { enabled },
    enabled
      ? "Online payments are on. Room seekers now see the pay button on accepted bookings."
      : "Online payments are off. No new payments can start; open ones are still confirmed.",
  );
}
