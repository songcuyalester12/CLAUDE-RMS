import { FlaskConical } from "lucide-react";

/** Goes on every page that shows sample figures. */
export function DemoNotice() {
  return (
    <p className="flex items-start gap-2.5 rounded-lg border border-primary bg-accent px-4 py-3 text-sm">
      <FlaskConical className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden="true" />
      <span>
        <strong className="font-semibold">Demonstration data.</strong> Every figure on this page is
        a sample, not a real record from your restaurants. Your actual stock and purchases are on
        the Inventory and Purchasing pages.
      </span>
    </p>
  );
}
