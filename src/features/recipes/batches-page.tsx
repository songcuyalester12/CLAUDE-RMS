import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordStatus } from "@/components/shared/record-status";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { DocumentFilters, type DocumentSearch } from "@/features/purchasing/requests-page";
import { RecordLink } from "@/features/purchasing/record-link";
import { formatDateTime } from "@/lib/dates";
import { exactQuantity, percent, pesoExact } from "@/lib/format";
import { batchesQuery } from "./recipes-service";
import { batchLook, yieldPct } from "./statuses";

const statuses = [
  { value: "all", label: "All" },
  { value: "pending", label: "Waiting for approval" },
  { value: "posted", label: "Added to stock" },
  { value: "rejected", label: "Rejected" },
  { value: "reversed", label: "Reversed" },
];

export function BatchesPage({
  search,
  onSearchChange,
}: {
  search: DocumentSearch;
  onSearchChange: (search: DocumentSearch) => void;
}) {
  const { can } = useAccess();
  const { labelOf, options: branches } = useBranches();
  const { data: batches } = useSuspenseQuery(batchesQuery);
  const text = (search.q ?? "").trim().toLowerCase();
  const shown = batches.filter(
    (batch) =>
      (!search.branch || batch.branchId === search.branch) &&
      (!search.status || batch.status === search.status) &&
      (!text ||
        `${batch.item} ${batch.reference} ${batch.producedBy}`.toLowerCase().includes(text)),
  );
  return (
    <div className="space-y-5">
      <PageIntro
        title="Batches"
        description="Sauces, rice and other items made ahead. Ingredients leave stock and the finished item enters."
      >
        {can("production.record") && (
          <Button asChild className="h-11">
            <Link to="/recipe-management/batches/new">
              <Plus aria-hidden="true" /> Record a batch
            </Link>
          </Button>
        )}
      </PageIntro>
      <DocumentFilters
        search={search}
        onSearchChange={onSearchChange}
        statuses={statuses}
        branches={branches}
        placeholder="Number, item, person"
      />
      {shown.length === 0 ? (
        <EmptyNote>
          {batches.length === 0 ? "No batches recorded yet." : "No batch matches."}
        </EmptyNote>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {shown.map((batch) => (
            <li key={batch.id}>
              <RecordLink
                to="/recipe-management/batches/$batchId"
                params={{ batchId: batch.id }}
                title={`${batch.item}, ${exactQuantity(batch.actual, batch.unit)}`}
                details={[
                  batch.reference,
                  branches.length > 1 && labelOf(batch.branchId),
                  `${percent(yieldPct(batch.actual, batch.expected))} of the expected ${exactQuantity(batch.expected, batch.unit)}`,
                  batch.producedBy,
                  formatDateTime(batch.producedAt),
                ]}
                amount={batch.cost === null ? null : pesoExact(batch.cost)}
                status={<RecordStatus {...batchLook(batch.status)} />}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
