/** Same drawing as public/favicon.svg. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="7" className="fill-primary" />
      <path
        d="M10.5 24.5v-17h7a5 5 0 0 1 0 10h-7M16.5 17.5l5.5 7"
        fill="none"
        className="stroke-primary-foreground"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
