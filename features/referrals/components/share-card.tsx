"use client";

import { Check, Copy, Share2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

/**
 * The person's code and sign-up link, with copy buttons and a WhatsApp share. Owners are
 * usually met in person, so the code is shown large enough to read out or type from a screen.
 */
export function ReferralShareCard({
  code,
  link,
  rewardText,
}: {
  code: string;
  link: string;
  /** e.g. "You earn ₹50 when an owner you refer gets their first listing approved." */
  rewardText: string;
}) {
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  async function copy(value: string, what: "code" | "link") {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard access can be refused (older browsers, insecure context); the text is still
      // on screen to copy by hand.
      setCopied(null);
    }
  }

  const message = `List your room on Sasta Room for free, no brokers. Sign up with my code ${code}: ${link}`;

  return (
    <div className="space-y-4">
      <div className="rounded-card-sm border-border bg-surface flex flex-wrap items-center justify-between gap-3 border p-4">
        <div>
          <p className="text-muted text-xs tracking-wide uppercase">Your referral code</p>
          <p className="font-mono text-2xl font-bold tracking-widest" data-testid="referral-code">
            {code}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => copy(code, "code")}>
          {copied === "code" ? (
            <Check className="h-4 w-4" aria-hidden />
          ) : (
            <Copy className="h-4 w-4" aria-hidden />
          )}
          {copied === "code" ? "Copied" : "Copy code"}
        </Button>
      </div>
      <div className="space-y-2">
        <p className="text-muted text-sm break-all">{link}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => copy(link, "link")}>
            {copied === "link" ? (
              <Check className="h-4 w-4" aria-hidden />
            ) : (
              <Copy className="h-4 w-4" aria-hidden />
            )}
            {copied === "link" ? "Copied" : "Copy sign-up link"}
          </Button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-pill bg-success inline-flex h-9 items-center gap-2 px-4 text-sm font-medium text-white"
          >
            <Share2 className="h-4 w-4" aria-hidden />
            Share on WhatsApp
          </a>
        </div>
      </div>
      <p className="text-muted text-sm">{rewardText}</p>
    </div>
  );
}
