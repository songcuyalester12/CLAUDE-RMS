import { Link, type LinkProps } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/dates";
import { Panel } from "./panel";

type PageAddress = NonNullable<LinkProps["to"]>;

interface RecordHeaderProps {
  back: { to: PageAddress; label: string };
  title: string;
  status?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}

/** The top of a page about one record: the way back, its number, its status and what can be done. */
export function RecordHeader({ back, title, status, children, actions }: RecordHeaderProps) {
  return (
    <div>
      <Button asChild variant="ghost" className="mb-3 -ml-3 h-10">
        <Link to={back.to}>
          <ArrowLeft aria-hidden="true" /> {back.label}
        </Link>
      </Button>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold">{title}</h1>
            {status}
          </div>
          <div className="mt-1 space-y-1 text-muted-foreground">{children}</div>
        </div>
        {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export interface Fact {
  label: string;
  value: ReactNode;
}

export function Facts({ facts }: { facts: readonly (Fact | false)[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
      {facts.map(
        (fact) =>
          fact && (
            <div key={fact.label} className="min-w-0">
              <dt className="text-sm text-muted-foreground">{fact.label}</dt>
              <dd className="font-medium break-words">{fact.value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

/** Amounts under a list of items, ending with the total. */
export function Totals({ rows }: { rows: readonly { label: string; value: string }[] }) {
  return (
    <dl className="ml-auto w-full max-w-xs space-y-1 text-sm">
      {rows.map((row, index) => (
        <div
          key={row.label}
          className={
            index === rows.length - 1
              ? "flex justify-between gap-4 border-t pt-2 text-base font-semibold"
              : "flex justify-between gap-4"
          }
        >
          <dt>{row.label}</dt>
          <dd className="tabular-nums">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const steps: Record<string, string> = {
  created: "Created",
  submitted: "Sent for approval",
  matched: "Approved with its request",
  approved: "Approved",
  rejected: "Rejected",
  updated: "Changed",
  cancelled: "Cancelled",
  closed: "Closed",
  deactivated: "Deactivated",
  reactivated: "Reactivated",
};

interface HistoryPanelProps {
  title?: string;
  entries: readonly {
    id: number;
    at: string;
    by: string;
    action: string;
    label: string | null;
    approvedBy: string | null;
    note: string | null;
  }[];
}

export function HistoryPanel({ entries, title = "Approval history" }: HistoryPanelProps) {
  return (
    <Panel title={title}>
      {entries.length === 0 ? (
        <p className="text-muted-foreground">Nothing yet.</p>
      ) : (
        <ol className="divide-y">
          {entries.map((entry) => (
            <li key={entry.id} className="py-3 first:pt-0 last:pb-0">
              <p>
                <span className="font-medium">{entry.label}</span>{" "}
                {(steps[entry.action] ?? entry.action).toLowerCase()} by{" "}
                {entry.approvedBy ?? entry.by}
              </p>
              <p className="text-sm text-muted-foreground">
                {formatDateTime(entry.at)}
                {entry.note && `. ${entry.note}`}
              </p>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

export function RecordMissing({ what, back }: { what: string; back: RecordHeaderProps["back"] }) {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-2xl font-semibold">{what} not found</h1>
      <p className="mt-3 text-muted-foreground">
        It does not exist, or it belongs to another branch.
      </p>
      <Button asChild className="mt-6 h-11 px-5">
        <Link to={back.to}>{back.label}</Link>
      </Button>
    </div>
  );
}
