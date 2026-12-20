"use client";

import { Building2, Handshake, UserRound } from "lucide-react";

import { cn } from "@/lib/utils/cn";

import type { SignupRole } from "../schema";

/**
 * The "I am a tenant / owner / listing partner" selector from the prototype. It is a
 * radio group under the hood, so the value travels with the form (name="role")
 * and keyboard users can switch with arrow keys.
 */
type RoleTabsProps = {
  value: SignupRole;
  onChange: (role: SignupRole) => void;
};

const roles: ReadonlyArray<{ value: SignupRole; label: string; Icon: typeof UserRound }> = [
  { value: "tenant", label: "Looking for a room", Icon: UserRound },
  { value: "owner", label: "Property owner", Icon: Building2 },
  { value: "partner", label: "Listing partner", Icon: Handshake },
];

export function RoleTabs({ value, onChange }: RoleTabsProps) {
  return (
    <fieldset className="rounded-card-sm bg-surface grid grid-cols-3 gap-1 p-1">
      <legend className="sr-only">Account type</legend>
      {roles.map(({ value: role, label, Icon }) => {
        const active = role === value;
        return (
          <label
            key={role}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-[10px] px-2 py-2.5 text-center text-xs font-medium transition sm:flex-row sm:gap-2 sm:text-sm",
              active ? "text-primary bg-white shadow-sm" : "text-muted hover:text-ink",
            )}
          >
            <input
              type="radio"
              name="role"
              value={role}
              checked={active}
              onChange={() => onChange(role)}
              className="sr-only"
            />
            <Icon className="h-4 w-4" aria-hidden />
            {label}
          </label>
        );
      })}
    </fieldset>
  );
}
