import { z } from "zod";

/**
 * Gateway-neutral payment types. Nothing here imports server-only code, so the
 * types and the stored-checkout schema can be shared with Client Components and tests.
 */
export const GATEWAYS = ["paysharp", "cashfree", "zoho"] as const;
export type GatewayId = (typeof GATEWAYS)[number];

export const gatewayLabels: Record<GatewayId, string> = {
  paysharp: "Paysharp (UPI)",
  cashfree: "Cashfree Payments",
  zoho: "Zoho Payments",
};

export function isGatewayId(value: unknown): value is GatewayId {
  return typeof value === "string" && (GATEWAYS as readonly string[]).includes(value);
}

/**
 * What the browser needs to reopen an order, stored in payments.checkout. Only handles the
 * gateway hands out for the browser anyway: never keys, never card or bank data.
 */
export const checkoutHandleSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("paysharp_intent"),
    intentUrl: z.string().startsWith("upi://"),
    gpayUrl: z.string().nullable(),
    phonepeUrl: z.string().nullable(),
  }),
  z.object({
    kind: z.literal("paysharp_qr"),
    qrCode: z.string().startsWith("data:image/"),
  }),
  z.object({
    kind: z.literal("cashfree"),
    paymentSessionId: z.string().min(1),
    environment: z.enum(["sandbox", "production"]),
  }),
  z.object({
    kind: z.literal("zoho"),
    paymentsSessionId: z.string().min(1),
    createdAt: z.iso.datetime(),
  }),
]);
export type CheckoutHandle = z.infer<typeof checkoutHandleSchema>;

/** What the pay button receives: the stored handle plus Zoho's public widget settings. */
export type ClientCheckout =
  | Exclude<CheckoutHandle, { kind: "zoho" }>
  | (Extract<CheckoutHandle, { kind: "zoho" }> & {
      accountId: string;
      apiKey: string;
      testMode: boolean;
    });

/** The gateway's authoritative answer for one order. */
export type GatewayStatus =
  | { state: "paid"; paymentId: string }
  | { state: "failed"; paymentId: string | null; reason: string }
  | { state: "pending" };

export type CreateOrderInput = {
  /** Our own order reference (`sr_…`), sent to the gateway as its order id / reference. */
  orderRef: string;
  amountInr: number;
  description: string;
  customer: { id: string; name: string; email: string | null; phone: string };
  /** Paysharp: a phone gets UPI app links, a computer gets a QR code to scan. */
  device: "mobile" | "desktop";
  notifyUrl: string;
  /** Where a redirect-based checkout (Cashfree in an in-app browser) sends the customer back. */
  returnUrl: string;
};

/** A webhook reduced to what we act on; field values are untrusted until re-checked. */
export type WebhookInstruction =
  | {
      kind: "payment";
      eventId: string;
      eventType: string;
      orderRef: string;
      paymentRef: string | null;
    }
  | {
      kind: "refund";
      eventId: string;
      eventType: string;
      orderRef: string | null;
      paymentRef: string | null;
      /** False when the gateway does not sign webhooks: confirm with its API first. */
      confirmed: boolean;
    }
  | { kind: "ignore"; eventId: string; eventType: string; reason: string };

/** Our order reference: 35 characters, inside every gateway's limit (Paysharp: 36). */
export function newOrderReference(): string {
  return `sr_${crypto.randomUUID().replaceAll("-", "")}`;
}
