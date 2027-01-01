import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { FilterSelect } from "@/components/shared/filter-select";
import { FormDialog } from "@/components/shared/form-dialog";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordTable, type RecordColumn } from "@/components/shared/record-table";
import { SearchBox } from "@/components/shared/search-box";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { termsText } from "@/config/purchasing";
import { useAccess } from "@/features/access/access-context";
import { pesoExact } from "@/lib/format";
import { SupplierForm } from "./supplier-form";
import { suppliersQuery, type Supplier } from "./suppliers-service";

export interface SupplierSearch {
  q?: string;
  restaurant?: string;
  show?: string;
}

export function SuppliersPage({
  search,
  onSearchChange,
}: {
  search: SupplierSearch;
  onSearchChange: (search: SupplierSearch) => void;
}) {
  const { access, can } = useAccess();
  const { data: suppliers } = useSuspenseQuery(suppliersQuery);
  const restaurants = new Map(
    access.branches.map((branch) => [branch.restaurantId, branch.restaurantName]),
  );
  const text = (search.q ?? "").trim().toLowerCase();
  const shown = suppliers.filter(
    (item) =>
      (!search.restaurant || item.restaurantId === search.restaurant) &&
      (search.show === "all" || item.isActive === (search.show !== "inactive")) &&
      (!text ||
        `${item.name} ${item.code} ${item.contactPerson ?? ""} ${item.products.map((product) => product.name).join(" ")}`
          .toLowerCase()
          .includes(text)),
  );

  function update(next: { [Key in keyof SupplierSearch]: string | undefined }) {
    const merged = { ...search, ...next };
    onSearchChange({
      ...(merged.q && { q: merged.q }),
      ...(merged.restaurant && merged.restaurant !== "every" && { restaurant: merged.restaurant }),
      ...(merged.show && merged.show !== "active" && { show: merged.show }),
    });
  }

  const columns: RecordColumn<Supplier>[] = [
    {
      header: "Supplier",
      wide: true,
      cell: (item) => (
        <>
          <Link
            to="/suppliers/$supplierId"
            params={{ supplierId: item.id }}
            className="text-base font-medium underline underline-offset-4 @4xl:text-sm"
          >
            {item.name}
          </Link>
          <span className="block text-muted-foreground">{item.code}</span>
          {restaurants.size > 1 && (
            <span className="block text-muted-foreground">
              {restaurants.get(item.restaurantId)}
            </span>
          )}
        </>
      ),
    },
    {
      header: "Contact",
      cell: (item) => (
        <>
          <span className="block">{item.contactPerson ?? "No name yet"}</span>
          {item.phone && (
            <a href={`tel:${item.phone}`} className="underline underline-offset-4">
              {item.phone}
            </a>
          )}
        </>
      ),
    },
    {
      header: "Products",
      cell: (item) => item.products.map((product) => product.name).join(", ") || "None yet",
    },
    { header: "Terms", cell: (item) => termsText(item.paymentTermsDays) },
    ...(can("purchasing.view_prices")
      ? ([
          {
            header: "Balance",
            numeric: true,
            cell: (item) => (
              <>
                <span className="block font-medium">{pesoExact(item.balance ?? 0)}</span>
                {(item.overdue ?? 0) > 0 && (
                  <span className="block text-destructive">
                    {pesoExact(item.overdue ?? 0)} overdue
                  </span>
                )}
              </>
            ),
          },
        ] satisfies RecordColumn<Supplier>[])
      : []),
    { header: "Status", cell: (item) => <StatusBadge active={item.isActive} /> },
  ];

  return (
    <div className="space-y-5">
      <PageIntro title="Suppliers" description="Who you buy from, and what you still owe them.">
        {can("suppliers.manage") && (
          <FormDialog
            title="Add supplier"
            trigger={
              <Button className="h-11">
                <Plus aria-hidden="true" /> Add supplier
              </Button>
            }
          >
            {(close) => (
              <SupplierForm
                onSaved={(name) => {
                  toast.success(`${name} was added.`);
                  close();
                }}
              />
            )}
          </FormDialog>
        )}
      </PageIntro>
      <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
        <SearchBox
          value={search.q ?? ""}
          onChange={(q) => update({ q })}
          placeholder="Name, code or product"
        />
        {restaurants.size > 1 && (
          <FilterSelect
            label="Restaurant"
            value={search.restaurant ?? "every"}
            onChange={(restaurant) => update({ restaurant })}
            options={[
              { value: "every", label: "All restaurants" },
              ...[...restaurants].map(([value, label]) => ({ value, label })),
            ]}
          />
        )}
        <FilterSelect
          label="Status"
          value={search.show ?? "active"}
          onChange={(show) => update({ show })}
          options={[
            { value: "active", label: "Active" },
            { value: "inactive", label: "Deactivated" },
            { value: "all", label: "All" },
          ]}
        />
      </div>
      {shown.length === 0 ? (
        <EmptyNote>
          {suppliers.length === 0
            ? "No suppliers yet. Add your first one."
            : "No supplier matches."}
        </EmptyNote>
      ) : (
        <RecordTable
          caption="Suppliers"
          columns={columns}
          rows={shown}
          rowKey={(item) => item.id}
        />
      )}
    </div>
  );
}
