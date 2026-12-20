/** Limits per action. Kept free of server-only imports so they can be unit tested. */
export type RateLimitRule = { scope: string; limit: number; windowSeconds: number };

export const rateLimitRules = {
  /**
   * Per IP. Students sign up from hostel and college Wi-Fi, and Indian mobile networks put many
   * phones behind one address (CGNAT), so a per-IP cap has to allow a whole room of people.
   */
  register: { scope: "register", limit: 30, windowSeconds: 60 * 60 },
  /** Per IP + email: guessing one account's password. */
  login: { scope: "login", limit: 10, windowSeconds: 15 * 60 },
  /** Per IP: one address trying many accounts. High enough for a shared network. */
  loginIp: { scope: "login-ip", limit: 150, windowSeconds: 15 * 60 },
  /** Per email: reset mails to one inbox. */
  forgotPassword: { scope: "forgot", limit: 3, windowSeconds: 60 * 60 },
  /** Per IP: reset mails to many inboxes. */
  forgotPasswordIp: { scope: "forgot-ip", limit: 30, windowSeconds: 60 * 60 },
  /** Per email: confirmation mails to one inbox (Supabase Auth also waits about a minute between two). */
  resendConfirmation: { scope: "resend-confirm", limit: 3, windowSeconds: 60 * 60 },
  /** Per IP: confirmation mails to many inboxes. */
  resendConfirmationIp: { scope: "resend-confirm-ip", limit: 30, windowSeconds: 60 * 60 },
  contact: { scope: "contact", limit: 5, windowSeconds: 60 * 60 },
  bookingRequest: { scope: "booking", limit: 10, windowSeconds: 60 * 60 },
  paymentOrder: { scope: "pay-order", limit: 10, windowSeconds: 10 * 60 },
  /** Per account: the pay screen asks every few seconds whether the gateway confirmed the payment. */
  paymentStatus: { scope: "pay-status", limit: 120, windowSeconds: 10 * 60 },
  /** Per account: saving payout details (each UPI check calls Paysharp). */
  payoutDetails: { scope: "payout-details", limit: 10, windowSeconds: 60 * 60 },
  /** Saving a listing with a typed "Other" city; each new name adds a hidden city row. */
  otherCity: { scope: "other-city", limit: 5, windowSeconds: 24 * 60 * 60 },
  /** Per account: current-password checks on the change-password page. */
  changePassword: { scope: "change-password", limit: 5, windowSeconds: 60 * 60 },
  /** Per account: password re-checks before deleting the account. */
  deleteAccount: { scope: "delete-account", limit: 5, windowSeconds: 60 * 60 },
  /** Changing the mobile number on a profile; a duplicate is refused, so cap lookups by number. */
  phoneChange: { scope: "phone-change", limit: 5, windowSeconds: 24 * 60 * 60 },
  /** Per partner: owner leads a day. A partner visits owners in person, so 30 is generous. */
  referralLead: { scope: "referral-lead", limit: 30, windowSeconds: 24 * 60 * 60 },
  /** Per account: wallet withdrawal requests and cancels. Only one can be open at a time anyway. */
  walletWithdraw: { scope: "wallet-withdraw", limit: 10, windowSeconds: 24 * 60 * 60 },
} as const satisfies Record<string, RateLimitRule>;
