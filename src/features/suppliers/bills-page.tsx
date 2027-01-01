import { useSuspenseQuery } from "@tanstack/react-query";

import { FilterSelect } from "@/components/shared/filter-select";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { SearchBox } from "@/components/shared/search-box";
import { useBranches } from "@/features/inventory/use-branches";
import type { DocumentSearch } from "@/features/purchasing/requests-page";
import { pesoExact } from "@/lib/format";
import { BillTable } from "./bill-table";
import { billsQuery } from "./suppliers-service";

export function BillsPage({
  search,
  onSearchChange,
}: {
  search: DocumentSearch;
  onSearchChange: (search: DocumentSearch) => void;
}) {
  const { options: branches } = useBranches();
  const { data: bills } = useSuspenseQuery(billsQuery(null));
  const status = search.status ?? "unpaid";
  const text = (search.q ?? "").trim().toLowerCase();
  const shown = bills.filter(
    (bill) =>
      (!search.branch || bill.branchId === search.branch) &&
      (status === "all" ||
        (status === "overdue"
          ? bill.overdue
          : status === "paid"
            ? bill.outstanding === 0
            : bill.outstanding > 0)) &&
      (!text ||
        `${bill.supplier} ${bill.documentNo} ${bill.reference} ${bill.orderReference}`
          .toLowerCase()
          .includes(text)),
  );
  const owed = shown.reduce((sum, bill) => sum + bill.outstanding, 0);

  function update(next: { [Key in keyof DocumentSearch]: string | undefined }) {
    const merged = { ...search, ...next };
    onSearchChange({
      ...(merged.q && { q: merged.q }),
      ...(merged.status && merged.status !== "unpaid" && { status: merged.status }),
      ...(merged.branch && merged.branch !== "every" && { branch: merged.branch }),
    });
  }

  return (
    <div className="space-y-5">
      <PageIntro
        title="Supplier bills"
        description="Each accepted delivery becomes a bill. Paying one never changes stock or expenses."
      />
      <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
        <SearchBox
          value={search.q ?? ""}
          onChange={(q) => update({ q })}
          placeholder="Supplier or invoice"
        />
        <FilterSelect
          label="Status"
          value={status}
          onChange={(next) => update({ status: next })}
          options={[
            { value: "unpaid", label: "Not fully paid" },
            { value: "overdue", label: "Overdue" },
            { value: "paid", label: "Paid" },
            { value: "all", label: "All" },
          ]}
        />
        {branches.length > 1 && (
          <FilterSelect
            label="Branch"
            value={search.branch ?? "every"}
            onChange={(branch) => update({ branch })}
            options={[{ value: "every", label: "All branches" }, ...branches]}
          />
        )}
      </div>
      {shown.length === 0 ? (
        <EmptyNote>{bills.length === 0 ? "No bills yet." : "No bill matches."}</EmptyNote>
      ) : (
        <>
          <p>
            Still owed: <strong className="font-semibold tabular-nums">{pesoExact(owed)}</strong>
          </p>
          <BillTable bills={shown} showSupplier />
        </>
      )}
    </div>
  );
}
