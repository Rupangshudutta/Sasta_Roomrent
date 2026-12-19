import type {
  CheckoutHandle,
  CreateOrderInput,
  GatewayId,
  GatewayStatus,
  WebhookInstruction,
} from "../types";

/**
 * One adapter per gateway. Adding a gateway means one new file implementing this, one enum
 * value in the database, and its env vars; the actions, webhook route and UI do not change.
 */
export type GatewayAdapter = {
  id: GatewayId;
  /** Every secret this gateway needs is present. Unconfigured gateways cannot be chosen. */
  configured(): boolean;
  createOrder(input: CreateOrderInput): Promise<CheckoutHandle>;
  /** Authoritative status, read from the gateway's API (never from the browser or a webhook). */
  fetchStatus(order: {
    orderRef: string;
    checkout: CheckoutHandle | null;
    /** A payment id named by a webhook, for gateways that can look a payment up directly. */
    paymentRefHint: string | null;
  }): Promise<GatewayStatus>;
  /** For gateways whose refund webhooks are unsigned: ask the API whether it really happened. */
  confirmRefund(paymentRef: string): Promise<boolean>;
  /** Is this request really from the gateway? Checked on the raw body before parsing. */
  verifyWebhook(request: { rawBody: string; headers: Headers; url: URL }): boolean;
  interpretWebhook(
    payload: Record<string, unknown>,
    rawBody: string,
    headers: Headers,
  ): WebhookInstruction;
};
