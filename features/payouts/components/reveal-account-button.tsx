"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";

import { revealPayoutAccountNumberAction } from "../actions";

/** Admin: shows the full account number for a manual payout, on demand. Every reveal is audited. */
export function RevealAccountButton({ ownerId, last4 }: { ownerId: string; last4: string }) {
  const [pending, startTransition] = useTransition();
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (value)
    return (
      <span className="inline-flex items-center gap-2">
        <span className="font-mono">{value}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setValue(null)}
          aria-label="Hide account number"
        >
          <EyeOff className="h-4 w-4" aria-hidden />
        </Button>
      </span>
    );

  return (
    <span className="inline-flex flex-col gap-1">
      <span className="inline-flex items-center gap-2">
        <span className="font-mono">XXXXXX{last4}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          loading={pending}
          aria-label="Show full account number"
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const result = await revealPayoutAccountNumberAction(ownerId);
              if (result.ok) setValue(result.data.accountNumber);
              else setError(result.message);
            })
          }
        >
          <Eye className="h-4 w-4" aria-hidden />
        </Button>
      </span>
      {error ? <span className="text-danger text-xs">{error}</span> : null}
    </span>
  );
}
