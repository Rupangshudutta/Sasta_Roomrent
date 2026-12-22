import { describe, expect, it } from "vitest";

import { paymentsSwitchSchema } from "./schema";

describe("paymentsSwitchSchema", () => {
  it("turns the form's on/off into a boolean", () => {
    expect(paymentsSwitchSchema.parse({ enabled: "on" })).toEqual({ enabled: true });
    expect(paymentsSwitchSchema.parse({ enabled: "off" })).toEqual({ enabled: false });
  });

  it("refuses anything else, so a broken form never switches payments on", () => {
    expect(paymentsSwitchSchema.safeParse({ enabled: "true" }).success).toBe(false);
    expect(paymentsSwitchSchema.safeParse({}).success).toBe(false);
  });
});
