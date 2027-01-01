import { useInfiniteQuery } from "@tanstack/react-query";

import { FilterSelect } from "@/components/shared/filter-select";
import { Button } from "@/components/ui/button";
import { ALL_BRANCHES } from "@/config/business";
import { roles } from "@/config/roles";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { formatDateTime } from "@/lib/dates";
import { auditQuery, type AuditEntry, type AuditSearch } from "./audit-service";
import { entities, entryChanges, entryTitle } from "./describe-entry";

interface AuditPageProps {
  search: AuditSearch;
  onSearchChange: (search: AuditSearch) => void;
}

export function AuditPage({ search, onSearchChange }: AuditPageProps) {
  const { access } = useAccess();
  const logs = useInfiniteQuery(auditQuery(search));
  const entries = logs.data?.pages.flat() ?? [];

  function update(next: AuditSearch) {
    const merged = { ...search, ...next };
    onSearchChange({
      ...(merged.branch && merged.branch !== ALL_BRANCHES && { branch: merged.branch }),
      ...(merged.entity && merged.entity !== "all" && { entity: merged.entity }),
    });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Audit logs</h1>
          <p className="mt-1 text-muted-foreground">
            Recorded automatically. Nobody can edit or delete these here.
          </p>
        </div>
        <div className="grid gap-3 sm:flex">
          <FilterSelect
            label="Branch"
            value={search.branch ?? ALL_BRANCHES}
            onChange={(branch) => update({ branch })}
            options={[
              { value: ALL_BRANCHES, label: "All branches" },
              ...access.branches.map((branch) => ({
                value: branch.id,
                label: branchLabel(branch, access.branches),
              })),
            ]}
          />
          <FilterSelect
            label="Type"
            value={search.entity ?? "all"}
            onChange={(entity) => update({ entity })}
            options={[
              { value: "all", label: "Everything" },
              ...entities.map((item) => ({ value: item.id, label: item.label })),
            ]}
          />
        </div>
      </div>

      {logs.isError ? (
        <div className="rounded-lg border bg-card p-6 text-center">
          <p>The audit logs did not load.</p>
          <Button className="mt-4 h-11" onClick={() => void logs.refetch()}>
            Try again
          </Button>
        </div>
      ) : logs.isPending ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : entries.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-center text-muted-foreground">
          Nothing recorded yet. Changes to restaurants, employees, stock and purchases will appear
          here.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {entries.map((entry) => (
            <Entry key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
      {logs.hasNextPage && (
        <Button
          variant="outline"
          className="h-11 w-full bg-card"
          disabled={logs.isFetchingNextPage}
          onClick={() => void logs.fetchNextPage()}
        >
          {logs.isFetchingNextPage ? "Loading…" : "Show older entries"}
        </Button>
      )}
    </div>
  );
}

function Entry({ entry }: { entry: AuditEntry }) {
  const role = roles.find((item) => item.id === entry.actor_role)?.name;
  const changes = entryChanges(entry);
  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-col gap-x-4 sm:flex-row sm:items-baseline sm:justify-between">
        <h2 className="font-medium">{entryTitle(entry)}</h2>
        <time dateTime={entry.occurred_at} className="shrink-0 text-sm text-muted-foreground">
          {formatDateTime(entry.occurred_at)}
        </time>
      </div>
      <p className="text-sm text-muted-foreground">
        By {entry.actor_name}
        {role && `, ${role}`}
        {entry.location && `. ${entry.location}`}
      </p>
      {changes.length > 0 && (
        <dl className="space-y-1 text-sm">
          {changes.map((change) => (
            <div key={change.label} className="grid gap-x-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
              <dt className="text-muted-foreground">{change.label}</dt>
              <dd className="break-words">
                {change.before !== null && (
                  <>
                    <span className="text-muted-foreground line-through">
                      <span className="sr-only">Before: </span>
                      {change.before}
                    </span>{" "}
                    <span aria-hidden="true">→</span> <span className="sr-only">Now: </span>
                  </>
                )}
                <span className="font-medium">{change.after}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}
