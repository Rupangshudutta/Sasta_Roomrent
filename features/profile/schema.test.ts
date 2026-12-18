import { describe, expect, it } from "vitest";

import { deleteAccountSchema } from "./schema";

describe("deleteAccountSchema", () => {
  it("accepts the exact confirmation word and a password", () => {
    const parsed = deleteAccountSchema.safeParse({
      confirmation: " DELETE ",
      currentPassword: "secret",
    });
    expect(parsed.success).toBe(true);
  });

  it.each(["delete", "Delete", "DELETE ME", ""])("rejects %j as the confirmation", (word) => {
    const parsed = deleteAccountSchema.safeParse({ confirmation: word, currentPassword: "x" });
    expect(parsed.success).toBe(false);
  });

  it("requires the password", () => {
    const parsed = deleteAccountSchema.safeParse({ confirmation: "DELETE", currentPassword: "" });
    expect(parsed.success).toBe(false);
  });
});
