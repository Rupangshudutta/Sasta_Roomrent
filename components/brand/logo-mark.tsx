import { cn } from "@/lib/utils/cn";

type LogoMarkProps = {
  /** "inverse" is a white tile with a red house, for use on the red brand bars. */
  variant?: "color" | "inverse";
  className?: string;
};

/**
 * The Sasta Room mark: a house with a rupee inside. Same drawing as app/icon.svg
 * (the favicon), kept inline so it inherits sizing and needs no extra request.
 */
export function LogoMark({ variant = "color", className }: LogoMarkProps) {
  const inverse = variant === "inverse";
  return (
    <svg
      viewBox="0 0 64 64"
      className={cn("h-8 w-8 shrink-0", className)}
      aria-hidden
      focusable="false"
    >
      <rect width="64" height="64" rx="14" className={inverse ? "fill-white" : "fill-brand"} />
      <g
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={inverse ? "stroke-primary" : "stroke-white"}
      >
        <path d="M11 31 32 13l21 18" strokeWidth="5" />
        <path d="M18 27v22h28V27" strokeWidth="5" />
        <path
          d="M26.5 32.5h11M26.5 37h11M29 32.5h2.5a4.5 4.5 0 0 1 0 9H28l7.5 6"
          strokeWidth="2.6"
        />
      </g>
    </svg>
  );
}
