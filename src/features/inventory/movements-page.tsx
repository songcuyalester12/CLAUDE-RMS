import { useInfiniteQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { FilterSelect } from "@/components/shared/filter-select";
import { FormDialog } from "@/components/shared/form-dialog";
import { FormError } from "@/components/shared/form-field";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordTable, type RecordColumn } from "@/components/shared/record-table";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { movementName, movementTypes } from "@/config/inventory";
import { useAccess } from "@/features/access/access-context";
import { formatDateTime } from "@/lib/dates";
import { exactQuantity, pesoExact, signedQuantity, unitCost } from "@/lib/format";
import { BranchFilters } from "./branch-filters";
import { IngredientPicker } from "./ingredient-picker";
import {
  ingredientsQuery,
  movementsQuery,
  useInventoryAction,
  type Movement,
  type MovementFilters,
} from "./inventory-service";
import { useBranches } from "./use-branches";

interface MovementsPageProps {
  search: MovementFilters;
  onSearchChange: (search: MovementFilters) => void;
}

export function MovementsPage({ search, onSearchChange }: MovementsPageProps) {
  const { can } = useAccess();
  const { labelOf, options: branches, restaurantOf } = useBranches();
  const { data: ingredients } = useSuspenseQuery(ingredientsQuery);
  const movements = useInfiniteQuery(movementsQuery(search));
  const rows = movements.data?.pages.flat() ?? [];

  function update(next: { [Key in keyof MovementFilters]: MovementFilters[Key] | undefined }) {
    const merged = { ...search, ...next };
    onSearchChange({
      ...(merged.branch && { branch: merged.branch }),
      ...(merged.location && { location: merged.location }),
      ...(merged.ingredient && { ingredient: merged.ingredient }),
      ...(merged.type && { type: merged.type }),
    });
  }

  const columns: RecordColumn<Movement>[] = [
    {
      header: "Reference",
      wide: true,
      cell: (row) => (
        <>
          <span className="block font-medium whitespace-nowrap">{row.reference}</span>
          <time dateTime={row.occurredAt} className="block text-muted-foreground">
            {formatDateTime(row.occurredAt)}
          </time>
        </>
      ),
    },
    {
      header: "Ingredient",
      cell: (row) => (
        <>
          <span className="block font-medium">{row.ingredient}</span>
          <span className="block text-muted-foreground">
            {[branches.length > 1 && labelOf(row.branchId), row.location]
              .filter(Boolean)
              .join(", ")}
          </span>
        </>
      ),
    },
    {
      header: "Type",
      cell: (row) => (
        <>
          {movementName(row.type)}
          {row.reverses && <span className="block text-muted-foreground">of {row.reverses}</span>}
          {row.reversedBy && (
            <span className="block text-muted-foreground">Reversed by {row.reversedBy}</span>
          )}
        </>
      ),
    },
    {
      header: "Quantity",
      numeric: true,
      cell: (row) =>
        row.type === "cost_change" ? (
          "No change"
        ) : (
          <>
            <span className="block font-medium">{signedQuantity(row.quantity, row.baseUnit)}</span>
            {row.unit !== row.baseUnit && (
              <span className="block text-xs text-muted-foreground">
                entered as {exactQuantity(Math.abs(row.enteredQuantity), row.unit)}
              </span>
            )}
          </>
        ),
    },
    ...(can("inventory.view_costs")
      ? ([
          {
            header: "Unit cost",
            numeric: true,
            cell: (row) =>
              row.unitCost === null ? "Hidden" : unitCost(row.unitCost, row.baseUnit),
          },
          {
            header: "Value",
            numeric: true,
            cell: (row) => (row.value === null ? "Hidden" : pesoExact(row.value)),
          },
        ] satisfies RecordColumn<Movement>[])
      : []),
    {
      header: "Employee",
      cell: (row) => (
        <>
          <span className="block">{row.responsible}</span>
          {row.approvedBy && row.approvedBy !== row.responsible && (
            <span className="block text-muted-foreground">Approved by {row.approvedBy}</span>
          )}
        </>
      ),
    },
    { header: "Reason", cell: (row) => row.reason },
    ...(can("inventory.adjust")
      ? ([
          {
            header: "Correct",
            wide: true,
            cell: (row) => <ReverseAction row={row} />,
          },
        ] satisfies RecordColumn<Movement>[])
      : []),
  ];

  return (
    <div className="space-y-5">
      <PageIntro
        title="Stock movements"
        description="A permanent record. Entries cannot be edited or deleted, only reversed."
      />
      <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
        <div className="sm:w-60">
          <IngredientPicker
            label="Ingredient"
            allLabel="All ingredients"
            value={search.ingredient ?? null}
            onChange={(ingredient) => update({ ingredient: ingredient ?? undefined })}
            options={ingredients.filter(
              (item) => !search.branch || item.restaurantId === restaurantOf(search.branch),
            )}
          />
        </div>
        <FilterSelect
          label="Type"
          value={search.type ?? "all"}
          onChange={(type) => update({ type: movementTypes.find((item) => item.id === type)?.id })}
          options={[
            { value: "all", label: "All types" },
            ...movementTypes.map((type) => ({ value: type.id, label: type.name })),
          ]}
        />
        <BranchFilters branch={search.branch} location={search.location} onChange={update} />
      </div>

      {movements.isError ? (
        <EmptyNote>
          <p>The movements did not load.</p>
          <Button className="mt-4 h-11" onClick={() => void movements.refetch()}>
            Try again
          </Button>
        </EmptyNote>
      ) : movements.isPending ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyNote>No stock movements here yet.</EmptyNote>
      ) : (
        <RecordTable
          caption="Stock movements"
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
        />
      )}
      {movements.hasNextPage && (
        <Button
          variant="outline"
          className="h-11 w-full bg-card"
          disabled={movements.isFetchingNextPage}
          onClick={() => void movements.fetchNextPage()}
        >
          {movements.isFetchingNextPage ? "Loading…" : "Show older movements"}
        </Button>
      )}
    </div>
  );
}

function ReverseAction({ row }: { row: Movement }) {
  if (row.reversedBy || row.type === "reversal" || row.type === "cost_change") return null;
  // A delivery is reversed as a whole in Stock Receiving, together with its bill.
  if (row.type === "receiving") return null;
  if (row.reversalPending) {
    return <span className="text-muted-foreground">Reversal waiting</span>;
  }
  return (
    <FormDialog
      title={`Reverse ${row.reference}?`}
      description={`Adds a new entry of ${signedQuantity(-row.quantity, row.baseUnit)} for ${row.ingredient}. The original stays on record.`}
      trigger={
        <Button variant="outline" className="h-10 bg-card" aria-label={`Reverse ${row.reference}`}>
          <Undo2 aria-hidden="true" /> Reverse
        </Button>
      }
    >
      {(close) => <ReverseForm row={row} close={close} />}
    </FormDialog>
  );
}

function ReverseForm({ row, close }: { row: Movement; close: () => void }) {
  const { access } = useAccess();
  const reverse = useInventoryAction("requestReversal");
  const [requestId] = useState(() => crypto.randomUUID());
  const [reason, setReason] = useState("");
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        reverse.mutate(
          { requestId, movementId: row.id, reason },
          {
            onSuccess: (outcome) => {
              toast.success(
                outcome.status === "approved"
                  ? `${row.reference} was reversed.`
                  : `${outcome.reference} was sent for approval.`,
              );
              close();
            },
          },
        );
      }}
    >
      <TextAreaField
        label="Reason"
        required
        minLength={3}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <FormError message={reverse.error?.message ?? null} />
      <Button type="submit" className="h-11 w-full" disabled={reverse.isPending}>
        {reverse.isPending
          ? "Saving…"
          : access.role === "owner"
            ? "Reverse this entry"
            : "Send for approval"}
      </Button>
    </form>
  );
}
