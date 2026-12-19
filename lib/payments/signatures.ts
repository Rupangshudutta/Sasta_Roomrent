import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Webhook authenticity checks, one per gateway. All comparisons are constant-time so the
 * response time cannot leak how much of a forged signature was right.
 */
function equalBytes(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Cashfree: base64(HMAC-SHA256(client secret, x-webhook-timestamp + raw body)).
 * The raw body must be used as received; re-serialised JSON changes "170.00" to 170.
 */
export function verifyCashfreeSignature(
  rawBody: string,
  timestamp: string,
  signature: string,
  clientSecret: string,
): boolean {
  if (!timestamp || !signature) return false;
  const expected = createHmac("sha256", clientSecret)
    .update(timestamp + rawBody)
    .digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(signature, "base64");
  } catch {
    return false;
  }
  return equalBytes(expected, provided);
}

/**
 * Zoho Payments: header `X-Zoho-Webhook-Signature: t=<ms>,v=<hex>`, where
 * v = HMAC-SHA256(webhook signing key, `${t}.${raw body}`).
 */
export function verifyZohoWebhookSignature(
  rawBody: string,
  header: string,
  signingKey: string,
): boolean {
  const parts = new Map<string, string>();
  for (const piece of header.split(",")) {
    const index = piece.indexOf("=");
    if (index > 0) parts.set(piece.slice(0, index).trim(), piece.slice(index + 1).trim());
  }
  const t = parts.get("t");
  const v = parts.get("v");
  if (!t || !v || !/^[0-9a-f]+$/i.test(v)) return false;
  const expected = createHmac("sha256", signingKey).update(`${t}.${rawBody}`).digest();
  return equalBytes(expected, Buffer.from(v, "hex"));
}

/** Constant-time equality for shared tokens of any length (hashing equalises lengths). */
export function tokensEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/** Stable id for gateways that send none: the hash of the exact body. */
export function bodyEventId(rawBody: string): string {
  return createHash("sha256").update(rawBody).digest("hex");
}
