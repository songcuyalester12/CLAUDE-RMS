import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { FilterSelect } from "@/components/shared/filter-select";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordStatus } from "@/components/shared/record-status";
import { SearchBox } from "@/components/shared/search-box";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { formatDay } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { RecordLink } from "./record-link";
import { requestsQuery } from "./purchasing-service";
import { requestLook } from "./statuses";

export interface DocumentSearch {
  q?: string;
  status?: string;
  branch?: string;
}

interface DocumentPageProps {
  search: DocumentSearch;
  onSearchChange: (search: DocumentSearch) => void;
}

const statuses = [
  { value: "all", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "pending", label: "Waiting for approval" },
  { value: "approved", label: "Approved, not ordered" },
  { value: "ordered", label: "Ordered" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
];

export function RequestsPage({ search, onSearchChange }: DocumentPageProps) {
  const { can } = useAccess();
  const { labelOf, options: branches } = useBranches();
  const { data: requests } = useSuspenseQuery(requestsQuery);
  const text = (search.q ?? "").trim().toLowerCase();
  const shown = requests.filter(
    (item) =>
      (!search.branch || item.branchId === search.branch) &&
      (!search.status ||
        (search.status === "ordered"
          ? item.orderReference !== null
          : item.status === search.status &&
            (search.status !== "approved" || item.orderReference === null))) &&
      (!text ||
        `${item.reference} ${item.supplier ?? ""} ${item.requestedBy} ${item.items.join(" ")}`
          .toLowerCase()
          .includes(text)),
  );

  return (
    <div className="space-y-5">
      <PageIntro title="Purchase requests" description="Every purchase starts here.">
        {can("purchasing.request") && (
          <Button asChild className="h-11">
            <Link to="/purchasing/requests/new">
              <Plus aria-hidden="true" /> New request
            </Link>
          </Button>
        )}
      </PageIntro>
      <DocumentFilters
        search={search}
        onSearchChange={onSearchChange}
        statuses={statuses}
        branches={branches}
      />
      {shown.length === 0 ? (
        <EmptyNote>
          {requests.length === 0 ? "No purchase requests yet." : "No request matches."}
        </EmptyNote>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {shown.map((item) => (
            <li key={item.id}>
              <RecordLink
                to="/purchasing/requests/$requestId"
                params={{ requestId: item.id }}
                title={item.items.join(", ") || "No items yet"}
                details={[
                  item.reference,
                  branches.length > 1 && labelOf(item.branchId),
                  item.supplier,
                  item.requestedBy,
                  item.requiredDate && `Needed ${formatDay(item.requiredDate)}`,
                ]}
                amount={item.total === null ? null : pesoExact(item.total)}
                status={<RecordStatus {...requestLook(item.status, item.orderReference)} />}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DocumentFilters({
  search,
  onSearchChange,
  statuses: choices,
  branches,
  placeholder = "Number, supplier, item",
}: DocumentPageProps & {
  placeholder?: string;
  statuses: { value: string; label: string }[];
  branches: { value: string; label: string }[];
}) {
  function update(next: { [Key in keyof DocumentSearch]: string | undefined }) {
    const merged = { ...search, ...next };
    onSearchChange({
      ...(merged.q && { q: merged.q }),
      ...(merged.status && merged.status !== "all" && { status: merged.status }),
      ...(merged.branch && merged.branch !== "all" && { branch: merged.branch }),
    });
  }
  return (
    <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
      <SearchBox
        value={search.q ?? ""}
        onChange={(q) => update({ q })}
        placeholder={placeholder}
      />
      <FilterSelect
        label="Status"
        value={search.status ?? "all"}
        onChange={(status) => update({ status })}
        options={choices}
      />
      {branches.length > 1 && (
        <FilterSelect
          label="Branch"
          value={search.branch ?? "all"}
          onChange={(branch) => update({ branch })}
          options={[{ value: "all", label: "All branches" }, ...branches]}
        />
      )}
    </div>
  );
}
