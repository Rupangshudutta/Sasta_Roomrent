import { describe, expect, it } from "vitest";

import { isUuid } from "./uuid";

describe("isUuid", () => {
  it("accepts the 8-4-4-4-12 hex shape in either case", () => {
    expect(isUuid("0f8b2c1e-3a4d-4e5f-8a9b-0c1d2e3f4a5b")).toBe(true);
    expect(isUuid("0F8B2C1E-3A4D-4E5F-8A9B-0C1D2E3F4A5B")).toBe(true);
  });

  it("accepts seeded ids that are not RFC version 4", () => {
    expect(isUuid("11111111-1111-1111-1111-111111111111")).toBe(true);
  });

  it("rejects anything Postgres would fail to cast", () => {
    expect(isUuid("-".repeat(36))).toBe(false);
    expect(isUuid("0f8b2c1e3a4d4e5f8a9b0c1d2e3f4a5b----")).toBe(false);
    expect(isUuid("0f8b2c1e-3a4d-4e5f-8a9b-0c1d2e3f4a5g")).toBe(false);
    expect(isUuid("0f8b2c1e-3a4d-4e5f-8a9b-0c1d2e3f4a5b ")).toBe(false);
    expect(isUuid("")).toBe(false);
  });
});
