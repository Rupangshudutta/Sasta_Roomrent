"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions/result";

type Choice = {
  /** Sent as `field`'s value. */
  value: string;
  label: string;
  variant?: "primary" | "outline" | "danger" | "ghost";
};

/**
 * Admin row decision: a short note plus one button per outcome (approve / reject / ...).
 * Each button submits its own value, so one form covers every outcome of a row.
 */
export function DecisionForm({
  action,
  hidden,
  field,
  choices,
  noteLabel = "Note (sent to the person)",
  notePlaceholder,
}: {
  action: (
    prev: ActionResult<undefined> | undefined,
    formData: FormData,
  ) => Promise<ActionResult<undefined>>;
  hidden: Record<string, string>;
  field: string;
  choices: readonly Choice[];
  noteLabel?: string;
  notePlaceholder?: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const id = `note-${Object.values(hidden).join("-")}`;

  if (state?.ok) {
    return (
      <p role="status" className="text-success text-xs">
        {state.message}
      </p>
    );
  }

  return (
    <form action={formAction} className="flex w-full max-w-sm flex-col gap-2">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <label className="text-xs font-medium" htmlFor={id}>
        {noteLabel}
      </label>
      <textarea
        id={id}
        name="note"
        rows={2}
        maxLength={300}
        placeholder={notePlaceholder}
        className="rounded-card-sm border-border border px-2 py-1.5 text-sm"
      />
      {state && !state.ok ? (
        <p role="alert" className="text-danger text-xs">
          {state.fieldErrors?.note?.[0] ?? state.message}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        {choices.map((c) => (
          <Button
            key={c.value}
            type="submit"
            name={field}
            value={c.value}
            size="sm"
            variant={c.variant ?? "outline"}
            disabled={pending}
          >
            {c.label}
          </Button>
        ))}
      </div>
    </form>
  );
}
