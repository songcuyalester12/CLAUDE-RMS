import { createLink, type LinkComponent } from "@tanstack/react-router";
import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from "react";

interface RecordRowProps extends Omit<ComponentPropsWithoutRef<"a">, "title"> {
  title: string;
  details: readonly (string | null | false | undefined)[];
  amount?: string | null;
  status: ReactNode;
}

const RecordRow = forwardRef<HTMLAnchorElement, RecordRowProps>(function RecordRow(
  { title, details, amount, status, ...props },
  ref,
) {
  return (
    <a
      ref={ref}
      {...props}
      className="grid gap-2 p-4 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4"
    >
      <span className="min-w-0">
        <span className="line-clamp-2 font-medium">{title}</span>
        <span className="block text-sm text-muted-foreground">
          {details.filter(Boolean).join(". ")}
        </span>
      </span>
      <span className="flex items-center justify-between gap-4 sm:flex-col sm:items-end sm:gap-1">
        {status}
        {amount && <span className="font-semibold tabular-nums">{amount}</span>}
      </span>
    </a>
  );
});

const RowLink = createLink(RecordRow);

/** One row of a list that opens a record: what it is about first, its number and people below. */
export const RecordLink: LinkComponent<typeof RecordRow> = (props) => <RowLink {...props} />;
