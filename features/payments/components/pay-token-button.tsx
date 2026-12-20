"use client";

import { ShieldCheck, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ClientCheckout } from "@/lib/payments/types";
import { formatInr } from "@/lib/utils/format";

import {
  checkPaymentStatusAction,
  createBookingTokenOrderAction,
  type CreateOrderData,
} from "../actions";

/**
 * Opens the admin-chosen gateway's checkout for the booking token:
 * - Paysharp: UPI app links on a phone, a QR code on a computer.
 * - Cashfree: its JS SDK checkout in a modal.
 * - Zoho Payments: its checkout widget.
 * Whatever the browser reports, the server asks the gateway before showing "paid".
 */
type Message = { tone: "error" | "info" | "success"; text: string } | null;

type CashfreeResult = { error?: { message?: string }; paymentDetails?: unknown };
type CashfreeInstance = {
  checkout: (options: {
    paymentSessionId: string;
    redirectTarget: "_modal";
  }) => Promise<CashfreeResult>;
};
type ZohoInstance = {
  requestPaymentMethod: (options: Record<string, unknown>) => Promise<{ payment_id?: string }>;
  close: () => Promise<void> | void;
};
declare global {
  interface Window {
    Cashfree?: (options: { mode: "sandbox" | "production" }) => CashfreeInstance;
    ZPayments?: new (config: Record<string, unknown>) => ZohoInstance;
  }
}

const CASHFREE_SRC = "https://sdk.cashfree.com/js/v3/cashfree.js";
const ZOHO_SRC = "https://static.zohocdn.com/zpay/zpay-js/v1/zpayments.js";
const POLL_MS = 4000;
const POLL_LIMIT = 75; // about 5 minutes

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing?.dataset.loaded === "true") return resolve();
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => {
      script.dataset.loaded = "true";
      resolve();
    });
    script.addEventListener("error", () => reject(new Error("checkout failed to load")));
    if (!existing) {
      script.src = src;
      script.async = true;
      document.body.appendChild(script);
    }
  });
}

function isMobileDevice(): boolean {
  return (
    window.matchMedia("(pointer: coarse)").matches &&
    window.matchMedia("(max-width: 1024px)").matches
  );
}

export function PayTokenButton({
  bookingId,
  amount,
  walletAvailable = 0,
}: {
  bookingId: string;
  /** The whole token. */
  amount: number;
  /** Most the wallet can pay (issue #46); 0 hides the checkbox. */
  walletAvailable?: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<Message>(null);
  const [useWallet, setUseWallet] = useState(false);
  const [upi, setUpi] = useState<{
    paymentId: string;
    checkout: ClientCheckout;
    amount: number;
  } | null>(null);
  const walletPart = useWallet ? walletAvailable : 0;
  const upiAmount = Math.round((amount - walletPart) * 100) / 100;
  const polls = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopPolling = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stopPolling, [stopPolling]);

  /** Asks the server (which asks the gateway). Returns true once the payment is settled. */
  const check = useCallback(
    async (paymentId: string, quiet: boolean): Promise<boolean> => {
      const result = await checkPaymentStatusAction({ paymentId });
      if (!result.ok) {
        if (!quiet) setMessage({ tone: "error", text: result.message });
        return result.code === "not_found" || result.code === "forbidden";
      }
      if (result.data.status === "paid") {
        setUpi(null);
        setMessage({ tone: "success", text: result.message ?? "Payment confirmed." });
        router.refresh();
        return true;
      }
      if (result.data.status === "failed") {
        setUpi(null);
        setMessage({ tone: "error", text: result.message ?? "The payment did not go through." });
        router.refresh();
        return true;
      }
      if (!quiet)
        setMessage({
          tone: "info",
          text: "We have not received the payment yet. This page updates by itself.",
        });
      return false;
    },
    [router],
  );

  const poll = useCallback(
    (paymentId: string) => {
      stopPolling();
      polls.current = 0;
      const tick = async () => {
        polls.current += 1;
        const done = await check(paymentId, true);
        if (!done && polls.current < POLL_LIMIT) timer.current = setTimeout(tick, POLL_MS);
        else if (!done)
          setMessage({
            tone: "info",
            text: "Still waiting for the bank. If money was deducted, it will show here automatically.",
          });
      };
      timer.current = setTimeout(tick, POLL_MS);
    },
    [check, stopPolling],
  );

  const openCheckout = async (order: CreateOrderData) => {
    const { checkout } = order;
    if (checkout.kind === "paysharp_intent" || checkout.kind === "paysharp_qr") {
      setUpi({ paymentId: order.paymentId, checkout, amount: order.amount });
      poll(order.paymentId);
      return;
    }

    if (checkout.kind === "cashfree") {
      await loadScript(CASHFREE_SRC);
      const Cashfree = window.Cashfree;
      if (!Cashfree) throw new Error("Cashfree unavailable");
      const result = await Cashfree({ mode: checkout.environment }).checkout({
        paymentSessionId: checkout.paymentSessionId,
        redirectTarget: "_modal",
      });
      await afterWidget(order.paymentId, result.error ? (result.error.message ?? null) : undefined);
      return;
    }

    await loadScript(ZOHO_SRC);
    const ZPayments = window.ZPayments;
    if (!ZPayments) throw new Error("Zoho Payments unavailable");
    const instance = new ZPayments({
      account_id: checkout.accountId,
      domain: "IN",
      otherOptions: { api_key: checkout.apiKey, is_test_mode: checkout.testMode },
    });
    let closedReason: string | null | undefined;
    try {
      await instance.requestPaymentMethod({
        amount: String(order.amount),
        currency_code: "INR",
        payments_session_id: checkout.paymentsSessionId,
        currency_symbol: "₹",
        business: "Sasta Room",
        description: order.description,
        address: {
          name: order.prefill.name,
          email: order.prefill.email,
          phone: order.prefill.phone,
        },
      });
    } catch (error) {
      closedReason = (error as { message?: string }).message ?? null;
    } finally {
      await instance.close();
    }
    await afterWidget(order.paymentId, closedReason);
  };

  /**
   * After a Cashfree or Zoho window closes, ask the gateway once. If nothing is settled and the
   * window reported an error or a close, the customer most likely cancelled; otherwise keep
   * checking, because UPI and net banking can confirm a little later.
   */
  const afterWidget = async (paymentId: string, closedReason: string | null | undefined) => {
    if (await check(paymentId, true)) return;
    if (closedReason !== undefined) {
      setMessage({
        tone: "info",
        text: "Payment not completed. You can pay the token any time before move-in.",
      });
      return;
    }
    setMessage({ tone: "info", text: "Confirming your payment…" });
    poll(paymentId);
  };

  const pay = () => {
    setMessage(null);
    stopPolling();
    startTransition(async () => {
      const created = await createBookingTokenOrderAction({
        bookingId,
        device: isMobileDevice() ? "mobile" : "desktop",
        useWallet: walletAvailable > 0 && useWallet,
      });
      if (!created.ok) {
        setMessage({ tone: "error", text: created.message });
        router.refresh();
        return;
      }
      try {
        await openCheckout(created.data);
      } catch {
        setMessage({
          tone: "error",
          text: "Could not load the payment window. Check your connection and try again.",
        });
      }
    });
  };

  return (
    <div className="space-y-3">
      {upi ? (
        <UpiPanel
          checkout={upi.checkout}
          amount={upi.amount}
          onCheck={() => startTransition(async () => void (await check(upi.paymentId, false)))}
          checking={pending}
        />
      ) : (
        <>
          {walletAvailable > 0 ? (
            <label className="border-border flex items-start gap-3 rounded-lg border p-3 text-sm">
              <input
                type="checkbox"
                checked={useWallet}
                onChange={(e) => setUseWallet(e.target.checked)}
                disabled={pending}
                className="accent-primary mt-0.5 h-5 w-5 shrink-0"
              />
              <span>
                <span className="font-medium">Use wallet money ({formatInr(walletAvailable)})</span>
                <span className="text-muted block text-xs">
                  {useWallet
                    ? `${formatInr(walletAvailable)} from your wallet + ${formatInr(upiAmount)} by UPI = ${formatInr(amount)}.`
                    : "From your referral rewards. You pay the rest by UPI."}
                </span>
              </span>
            </label>
          ) : null}
          <Button onClick={pay} loading={pending} fullWidth>
            {walletPart > 0
              ? `Pay ${formatInr(upiAmount)} by UPI`
              : `Pay booking token ${formatInr(amount)} by UPI`}
          </Button>
        </>
      )}
      <p className="text-muted flex items-start gap-2 text-xs">
        <ShieldCheck className="text-success mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        UPI only (Google Pay, PhonePe, Paytm, BHIM or any UPI app). We never see your UPI PIN.
      </p>
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
    </div>
  );
}

function UpiPanel({
  checkout,
  amount,
  onCheck,
  checking,
}: {
  checkout: ClientCheckout;
  amount: number;
  onCheck: () => void;
  checking: boolean;
}) {
  return (
    <div className="border-border space-y-3 rounded-lg border p-4 text-sm">
      {checkout.kind === "paysharp_qr" ? (
        <>
          <p className="font-medium">Scan with any UPI app to pay {formatInr(amount)}</p>
          {/* A data: URL from Paysharp, so next/image adds nothing here. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={checkout.qrCode}
            alt={`UPI QR code to pay ${formatInr(amount)}`}
            width={220}
            height={220}
            className="mx-auto rounded bg-white p-2"
          />
        </>
      ) : checkout.kind === "paysharp_intent" ? (
        <>
          <p className="font-medium">Pay {formatInr(amount)} in your UPI app</p>
          <div className="grid gap-2">
            <a
              href={checkout.intentUrl}
              className="bg-primary rounded-pill flex h-11 items-center justify-center gap-2 text-white"
            >
              <Smartphone className="h-4 w-4" aria-hidden /> Open UPI app
            </a>
            {checkout.gpayUrl ? (
              <a
                href={checkout.gpayUrl}
                className="border-border rounded-pill flex h-11 items-center justify-center border"
              >
                Google Pay
              </a>
            ) : null}
            {checkout.phonepeUrl ? (
              <a
                href={checkout.phonepeUrl}
                className="border-border rounded-pill flex h-11 items-center justify-center border"
              >
                PhonePe
              </a>
            ) : null}
          </div>
        </>
      ) : null}
      <p className="text-muted">
        Keep this page open. It updates by itself once the payment goes through.
      </p>
      <Button type="button" variant="outline" onClick={onCheck} loading={checking} fullWidth>
        I have paid, check now
      </Button>
    </div>
  );
}
