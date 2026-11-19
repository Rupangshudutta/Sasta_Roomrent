import type {
  ClipboardEvent,
  InputEvent,
  InputHTMLAttributes,
  KeyboardEvent,
  ReactNode,
  TextareaHTMLAttributes,
} from "react";

import { cn } from "@/lib/utils/cn";

import { controlClass } from "./control-class";
import { SearchableSelect, Select } from "./dropdown";
import type { DropdownOption } from "./dropdown-options";

export { controlClass };

/**
 * Form field primitives. Each control is wired for accessibility by default:
 * label `htmlFor` ↔ control `id`, `aria-invalid` and `aria-describedby` point at
 * the error text so screen readers announce validation failures.
 */

type FieldShellProps = {
  id: string;
  label: string;
  hint?: string;
  errors?: string[];
  required?: boolean;
  children: ReactNode;
  className?: string;
};

export function FieldShell({
  id,
  label,
  hint,
  errors,
  required,
  children,
  className,
}: FieldShellProps) {
  const hasError = Boolean(errors?.length);
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-ink text-sm font-medium">
        {label}
        {required ? <span className="text-primary ml-0.5">*</span> : null}
      </label>
      {children}
      {hasError ? (
        // Every message, not just the first: a field can fail several rules at once
        // and the user should be able to fix them all in one pass.
        <ul id={`${id}-error`} role="alert" className="text-danger space-y-0.5 text-xs">
          {errors?.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-muted text-xs">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function describedBy(id: string, errors?: string[], hint?: string) {
  if (errors?.length) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
}

/**
 * `<input type="number">` accepts "e", "+" and "-" because they are valid in
 * scientific notation, so "1e5" can be typed. Our amounts and counts are plain
 * non-negative numbers, so block those keys and non-numeric pastes. The zod schemas
 * reject such values too; this only stops them being typed.
 */
const blockedNumberKeys = new Set(["e", "E", "+", "-"]);

export const numberInputGuards = {
  onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (blockedNumberKeys.has(event.key)) event.preventDefault();
  },
  onPaste(event: ClipboardEvent<HTMLInputElement>) {
    if (!/^\s*\d*(\.\d*)?\s*$/.test(event.clipboardData.getData("text"))) event.preventDefault();
  },
};

/**
 * `<input type="tel">` accepts any text, so letters could be typed into phone
 * fields. Keep only what a phone number is written with (digits, spaces, "+" and
 * "-"); this runs on typing, paste and autofill alike. `indianPhoneSchema` still
 * validates the number on the server.
 *
 * The length cap is applied after cleaning rather than with the `maxLength`
 * attribute: the browser truncates a paste to `maxLength` before this runs, so
 * "+91 (987) 654-3210" would otherwise lose its last digits.
 */
const telDisallowed = /[^\d\s+-]/g;
/** Longest real format, "0091 98765 43210" or "+91-987-654-3210". */
export const TEL_MAX_LENGTH = 16;

export function sanitizeTelInput(
  event: { currentTarget: HTMLInputElement },
  maxLength = TEL_MAX_LENGTH,
) {
  const input = event.currentTarget;
  const cleaned = input.value.replace(telDisallowed, "").slice(0, maxLength);
  if (cleaned === input.value) return;
  const caret = input.selectionStart ?? input.value.length;
  const nextCaret = Math.min(
    input.value.slice(0, caret).replace(telDisallowed, "").length,
    cleaned.length,
  );
  input.value = cleaned;
  input.setSelectionRange(nextCaret, nextCaret);
}

type InputFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> &
  Omit<FieldShellProps, "children">;

export function InputField({
  id,
  label,
  hint,
  errors,
  required,
  className,
  ...props
}: InputFieldProps) {
  return (
    <FieldShell
      id={id}
      label={label}
      hint={hint}
      errors={errors}
      required={required}
      className={className}
    >
      <input
        id={id}
        name={props.name ?? id}
        required={required}
        aria-invalid={errors?.length ? true : undefined}
        aria-describedby={describedBy(id, errors, hint)}
        className={controlClass}
        {...props}
        {...(props.type === "number"
          ? {
              onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
                numberInputGuards.onKeyDown(event);
                props.onKeyDown?.(event);
              },
              onPaste: (event: ClipboardEvent<HTMLInputElement>) => {
                numberInputGuards.onPaste(event);
                props.onPaste?.(event);
              },
            }
          : {})}
        {...(props.type === "tel"
          ? {
              maxLength: undefined,
              onInput: (event: InputEvent<HTMLInputElement>) => {
                sanitizeTelInput(event, props.maxLength ?? TEL_MAX_LENGTH);
                props.onInput?.(event);
              },
            }
          : {})}
      />
    </FieldShell>
  );
}

type SelectFieldProps = Omit<FieldShellProps, "children"> & {
  name?: string;
  options: readonly DropdownOption[];
  defaultValue?: string | number | null;
  placeholder?: string;
  disabled?: boolean;
  onValueChange?: (value: string) => void;
  /** Type-to-filter control for long lists; `pinnedOptions` stay listed whatever is typed. */
  searchable?: boolean;
  pinnedOptions?: readonly DropdownOption[];
};

export function SelectField({
  id,
  label,
  hint,
  errors,
  required,
  className,
  name,
  options,
  defaultValue,
  placeholder,
  disabled,
  onValueChange,
  searchable,
  pinnedOptions,
}: SelectFieldProps) {
  const shared = {
    id,
    label,
    name: name ?? id,
    options,
    defaultValue,
    placeholder,
    required,
    disabled,
    onValueChange,
    "aria-invalid": errors?.length ? true : undefined,
    "aria-describedby": describedBy(id, errors, hint),
  };
  return (
    <FieldShell
      id={id}
      label={label}
      hint={hint}
      errors={errors}
      required={required}
      className={className}
    >
      {searchable ? (
        <SearchableSelect {...shared} pinnedOptions={pinnedOptions} />
      ) : (
        <Select {...shared} />
      )}
    </FieldShell>
  );
}

type TextareaFieldProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> &
  Omit<FieldShellProps, "children">;

export function TextareaField({
  id,
  label,
  hint,
  errors,
  required,
  className,
  ...props
}: TextareaFieldProps) {
  return (
    <FieldShell
      id={id}
      label={label}
      hint={hint}
      errors={errors}
      required={required}
      className={className}
    >
      <textarea
        id={id}
        name={props.name ?? id}
        required={required}
        aria-invalid={errors?.length ? true : undefined}
        aria-describedby={describedBy(id, errors, hint)}
        className={cn(controlClass, "min-h-28 resize-y")}
        {...props}
      />
    </FieldShell>
  );
}
