"use client";

import { Loader2 } from "lucide-react";
import type { Route } from "next";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

/** Spinner while this link's navigation is in flight; must render inside the <Link>. */
function PendingSpinner() {
  const { pending } = useLinkStatus();
  return pending ? (
    <Loader2 className="text-primary ml-auto h-4 w-4 animate-spin" aria-label="Loading" />
  ) : null;
}

/**
 * The nav entry that owns the current page: the longest href that is the path or a
 * prefix of it, so "/owner" is not active on "/owner/properties" and "My listings"
 * stays active on a listing's own page.
 */
function activeHref(pathname: string, hrefs: readonly string[]) {
  return hrefs
    .filter((href) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.length - a.length)[0];
}

/**
 * Dashboard sidebar link: highlights the current section and shows a spinner while
 * its page loads (when the route's loading skeleton was not prefetched yet).
 */
export function DashboardNavLink({
  href,
  label,
  icon,
  siblings,
}: {
  href: Route;
  label: string;
  icon: ReactNode;
  siblings: readonly string[];
}) {
  const pathname = usePathname();
  const active = activeHref(pathname, siblings) === href;
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-card-sm flex items-center gap-3 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
        active ? "bg-primary/10 text-primary" : "text-ink hover:bg-surface",
      )}
    >
      <span className={active ? "text-primary" : "text-muted"}>{icon}</span>
      {label}
      <PendingSpinner />
    </Link>
  );
}
