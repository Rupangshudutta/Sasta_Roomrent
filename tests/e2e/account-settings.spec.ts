import { expect, test } from "@playwright/test";

/**
 * Live check of issue #52 against a deployed environment, with the same confirmed OWNER account
 * as owner-flow.spec.ts. It only opens and closes things, so it never changes or deletes the
 * account. Skipped without credentials.
 */
const email = process.env.E2E_OWNER_EMAIL;
const password = process.env.E2E_OWNER_PASSWORD;

test.describe("account settings (live)", () => {
  test.skip(!email || !password, "E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD not set");

  test("sign-in lands home; delete opens a dialog; change password has its own page", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email address").fill(email!);
    await page.locator("#password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/owner/profile");
    const dialog = page.getByRole("dialog", { name: "Delete your account?" });
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "Delete account" }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Your current password")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await page.getByRole("link", { name: "Change password" }).click();
    await expect(page).toHaveURL(/\/change-password$/);
    await expect(page.getByLabel("Current password")).toBeVisible();
    await expect(page.getByLabel("New password", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Confirm new password")).toBeVisible();
  });
});
