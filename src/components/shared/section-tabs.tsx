import { Link, type LinkProps } from "@tanstack/react-router";

export interface SectionTab {
  to: NonNullable<LinkProps["to"]>;
  label: string;
  /** For the module's first page, whose address starts every other one. */
  exact?: boolean;
  /** How many records wait for this person's decision. */
  waiting?: number;
}

/** The row of pages inside one module. Scrolls sideways on phones. */
export function SectionTabs({ label, tabs }: { label: string; tabs: readonly SectionTab[] }) {
  return (
    <nav aria-label={label} className="-mx-4 overflow-x-auto border-b px-4 sm:mx-0 sm:px-0">
      <ul className="flex w-max gap-1">
        {tabs.map((tab) => (
          <li key={tab.to}>
            <Link
              to={tab.to}
              activeOptions={{ exact: tab.exact ?? false, includeSearch: false }}
              className="flex h-11 items-center gap-2 rounded-t-md border-b-2 border-transparent px-2.5 text-sm font-medium text-muted-foreground sm:px-3 sm:text-base hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset data-[status=active]:border-primary data-[status=active]:text-foreground"
            >
              {tab.label}
              {tab.waiting !== undefined && tab.waiting > 0 && (
                <span className="rounded-full bg-primary px-2 text-xs leading-5 font-semibold text-primary-foreground">
                  {tab.waiting}
                  <span className="sr-only"> waiting</span>
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
