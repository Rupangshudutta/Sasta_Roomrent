import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  bodyEventId,
  tokensEqual,
  verifyCashfreeSignature,
  verifyZohoWebhookSignature,
} from "./signatures";

describe("verifyCashfreeSignature", () => {
  const secret = "cf_test_secret";
  const body = '{"type":"PAYMENT_SUCCESS_WEBHOOK","data":{"payment":{"payment_amount":170.00}}}';
  const timestamp = "1734340423138";
  const good = createHmac("sha256", secret)
    .update(timestamp + body)
    .digest("base64");

  it("accepts base64 HMAC of timestamp + raw body", () => {
    expect(verifyCashfreeSignature(body, timestamp, good, secret)).toBe(true);
  });
  it("rejects a re-serialised body, another timestamp, another secret or no signature", () => {
    expect(verifyCashfreeSignature(JSON.stringify(JSON.parse(body)), timestamp, good, secret)).toBe(
      false,
    );
    expect(verifyCashfreeSignature(body, "1734340423139", good, secret)).toBe(false);
    expect(verifyCashfreeSignature(body, timestamp, good, "other")).toBe(false);
    expect(verifyCashfreeSignature(body, timestamp, "", secret)).toBe(false);
    expect(verifyCashfreeSignature(body, "", good, secret)).toBe(false);
    expect(verifyCashfreeSignature(body, timestamp, "%%%not-base64%%%", secret)).toBe(false);
  });
});

describe("verifyZohoWebhookSignature", () => {
  const key = "zoho_signing_key";
  const body = '{ "status": "success" }';
  const t = "1734340423138";
  const v = createHmac("sha256", key).update(`${t}.${body}`).digest("hex");

  it("accepts t=..,v=.. over `t.body`, with or without spaces", () => {
    expect(verifyZohoWebhookSignature(body, `t=${t},v=${v}`, key)).toBe(true);
    expect(verifyZohoWebhookSignature(body, `t=${t}, v=${v}`, key)).toBe(true);
  });
  it("rejects tampering and malformed headers", () => {
    expect(verifyZohoWebhookSignature(body + " ", `t=${t},v=${v}`, key)).toBe(false);
    expect(verifyZohoWebhookSignature(body, `t=1,v=${v}`, key)).toBe(false);
    expect(verifyZohoWebhookSignature(body, `v=${v}`, key)).toBe(false);
    expect(verifyZohoWebhookSignature(body, `t=${t},v=zz`, key)).toBe(false);
    expect(verifyZohoWebhookSignature(body, "", key)).toBe(false);
  });
});

describe("tokensEqual / bodyEventId", () => {
  it("compares tokens of any length and refuses empty ones", () => {
    expect(tokensEqual("abc", "abc")).toBe(true);
    expect(tokensEqual("abc", "abcd")).toBe(false);
    expect(tokensEqual("", "")).toBe(false);
  });
  it("gives the same id for the same body only", () => {
    expect(bodyEventId("a")).toBe(bodyEventId("a"));
    expect(bodyEventId("a")).not.toBe(bodyEventId("b"));
  });
});
