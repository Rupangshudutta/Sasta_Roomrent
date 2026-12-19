import { expect, test } from "@playwright/test";

test.describe("booking request guards", () => {
  test("request page sends visitors to sign in and brings them back", async ({ page }) => {
    const id = "00000000-0000-4000-8000-000000000001";
    await page.goto(`/properties/${id}/request`);
    await expect(page).toHaveURL(
      new RegExp(`/login\\?next=${encodeURIComponent(`/properties/${id}/request`)}`),
    );
  });

  for (const path of ["/dashboard/bookings", "/owner/bookings"] as const) {
    test(`${path} requires sign in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path)}`));
    });
  }
});

test.describe("payments webhooks", () => {
  for (const gateway of ["paysharp", "cashfree", "zoho"] as const) {
    test(`${gateway}: rejects GET and unsigned POSTs`, async ({ request }) => {
      const get = await request.get(`/api/payments/webhook/${gateway}`);
      expect(get.status()).toBe(405);
      const post = await request.post(`/api/payments/webhook/${gateway}`, {
        data: { orderId: "sr_test", status: "SUCCESS" },
        headers: {
          "x-webhook-signature": "deadbeef",
          "x-zoho-webhook-signature": "t=1,v=deadbeef",
        },
      });
      // 503 when the gateway is not configured (local/CI), 400 for a bad signature when it is.
      expect([400, 503]).toContain(post.status());
    });
  }

  test("unknown gateways are not found", async ({ request }) => {
    const post = await request.post("/api/payments/webhook/razorpay", { data: {} });
    expect(post.status()).toBe(404);
  });
});
