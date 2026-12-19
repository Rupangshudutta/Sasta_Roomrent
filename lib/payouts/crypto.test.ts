import { describe, expect, it } from "vitest";

import { decryptField, encryptField } from "./crypto";

const key = Buffer.alloc(32, 7).toString("base64");
const owner = "8135c3dc-43fb-48f3-ab7f-4fd1754e30f4";

describe("payout field encryption", () => {
  it("round-trips and never repeats a ciphertext", () => {
    const a = encryptField("123456789012", key, owner);
    const b = encryptField("123456789012", key, owner);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
    expect(a).not.toContain("123456789012");
    expect(decryptField(a, key, owner)).toBe("123456789012");
  });

  it("fails for another owner's row, another key, or a tampered value", () => {
    const sealed = encryptField("123456789012", key, owner);
    expect(() => decryptField(sealed, key, "someone-else")).toThrow();
    expect(() => decryptField(sealed, Buffer.alloc(32, 8).toString("base64"), owner)).toThrow();
    const [v, iv, data] = sealed.split(":");
    const flipped = Buffer.from(data ?? "", "base64");
    flipped[0] = (flipped[0] ?? 0) ^ 1;
    expect(() => decryptField(`${v}:${iv}:${flipped.toString("base64")}`, key, owner)).toThrow();
    expect(() => decryptField("v2:abc:def", key, owner)).toThrow(/format/);
  });

  it("refuses a key that is not 32 bytes", () => {
    expect(() => encryptField("1", Buffer.alloc(16).toString("base64"), owner)).toThrow(/32 bytes/);
  });
});
