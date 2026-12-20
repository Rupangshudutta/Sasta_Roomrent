import type { Route } from "next";
import Link from "next/link";

import { cn } from "@/lib/utils/cn";

/** Filter pills for the admin referral pages, matching the users page. */
export function StatusTabs({
  tabs,
  active,
  href,
}: {
  tabs: readonly { value: string; label: string }[];
  active: string;
  href: (value: string) => Route;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {tabs.map((t) => (
        <Link
          key={t.value}
          href={href(t.value)}
          aria-current={active === t.value ? "page" : undefined}
          className={cn(
            "rounded-pill border px-3.5 py-1.5 text-sm font-medium transition",
            active === t.value
              ? "border-primary bg-primary text-white"
              : "border-border hover:border-primary/50 bg-white",
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
