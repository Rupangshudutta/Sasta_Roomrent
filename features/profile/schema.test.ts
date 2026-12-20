import { describe, expect, it } from "vitest";

import { changePasswordSchema, deleteAccountSchema } from "./schema";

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

describe("changePasswordSchema", () => {
  const valid = {
    currentPassword: "Old-pass1",
    password: "New-pass2",
    confirmPassword: "New-pass2",
  };

  it("accepts the current password and a matching strong new one", () => {
    expect(changePasswordSchema.safeParse(valid).success).toBe(true);
  });

  it("requires the current password", () => {
    const parsed = changePasswordSchema.safeParse({ ...valid, currentPassword: "" });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.some((i) => i.path[0] === "currentPassword")).toBe(true);
  });

  it("rejects a new password that does not match its confirmation", () => {
    const parsed = changePasswordSchema.safeParse({ ...valid, confirmPassword: "New-pass3" });
    expect(parsed.error?.issues.some((i) => i.path[0] === "confirmPassword")).toBe(true);
  });

  it("rejects a weak new password", () => {
    const parsed = changePasswordSchema.safeParse({
      ...valid,
      password: "weak",
      confirmPassword: "weak",
    });
    expect(parsed.error?.issues.some((i) => i.path[0] === "password")).toBe(true);
  });

  it("rejects reusing the current password as the new one", () => {
    const parsed = changePasswordSchema.safeParse({
      currentPassword: "Same-pass1",
      password: "Same-pass1",
      confirmPassword: "Same-pass1",
    });
    expect(parsed.error?.issues.map((i) => i.message)).toContain(
      "Choose a new password, not your current one",
    );
  });
});
