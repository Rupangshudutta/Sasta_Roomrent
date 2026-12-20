import { Alert } from "@/components/ui/alert";

import type { PartnerProfile } from "../queries";

/** What a partner can do right now, from their account's review status. */
export function PartnerStatusAlert({ partner }: { partner: PartnerProfile | null }) {
  if (!partner || partner.status === "pending") {
    return (
      <Alert tone="info" title="Your partner account is waiting for approval">
        Our team checks new partner accounts, usually within two working days. You can already share
        your code; owner leads open once you are approved.
      </Alert>
    );
  }
  if (partner.status === "approved") return null;
  return (
    <Alert
      tone="error"
      title={
        partner.status === "rejected"
          ? "Your partner application was not approved"
          : "Your partner account is paused"
      }
    >
      {partner.review_note ?? "Contact support if you have questions."} Owners you refer from now on
      do not earn rewards.
    </Alert>
  );
}
