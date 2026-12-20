import Link from "next/link";

import { DeleteAccountDialog, type DeletableRole } from "./delete-account-form";

/**
 * The quiet row under a profile (issue #52): "Change password" goes to its own page, and
 * "Delete account" is a small link that opens a confirmation dialog, so neither can be
 * pressed by mistake while editing the profile.
 */
export function AccountLinks({ role }: { role: DeletableRole }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-1">
      <Link
        href="/change-password"
        className="text-primary text-sm font-medium underline-offset-4 hover:underline"
      >
        Change password
      </Link>
      <DeleteAccountDialog role={role} />
    </div>
  );
}
