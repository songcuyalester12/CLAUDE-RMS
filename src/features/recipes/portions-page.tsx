import { useSuspenseQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { DateRangeFilter } from "@/components/shared/date-range-filter";
import { ReasonDialog } from "@/components/shared/decision-buttons";
import { FilterSelect } from "@/components/shared/filter-select";
import { FormDialog } from "@/components/shared/form-dialog";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordStatus } from "@/components/shared/record-status";
import { RecordTable, type RecordColumn } from "@/components/shared/record-table";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { useRecordAction } from "@/lib/database";
import { rangeSearch, type DashboardSearch, type ResolvedRange } from "@/lib/date-range";
import { formatDateTime, manilaToday, shiftMonth } from "@/lib/dates";
import { exactQuantity, percent, pesoExact, signedQuantity } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PortionAlerts } from "./portion-alerts";
import { PortionForm } from "./portion-form";
import { portionsQuery, voidPortion, type PortionCheck } from "./recipes-service";

export function PortionsPage({
  search,
  range,
  onSearchChange,
}: {
  search: DashboardSearch;
  range: ResolvedRange;
  onSearchChange: (search: DashboardSearch) => void;
}) {
  const { can } = useAccess();
  const { labelOf, options: branches } = useBranches();
  const { data } = useSuspenseQuery(portionsQuery(search.branch ?? null, range.from, range.to));
  const cancel = useRecordAction(voidPortion);
  const today = manilaToday();
  const seesCosts = can("costing.view");
  const flagged = data.checks.filter((check) => check.isOutside && !check.isVoid).length;

  const columns: RecordColumn<PortionCheck>[] = [
    {
      header: "Menu item",
      wide: true,
      cell: (check) => (
        <>
          <span className="block font-medium">{check.item}</span>
          <span className="block text-muted-foreground">
            {check.reference}
            {branches.length > 1 && `. ${labelOf(check.branchId)}`}
          </span>
        </>
      ),
    },
    {
      header: "Standard",
      numeric: true,
      cell: (check) => exactQuantity(check.standard, check.unit),
    },
    {
      header: "Measured",
      numeric: true,
      cell: (check) => exactQuantity(check.actual, check.unit),
    },
    {
      header: "Difference",
      numeric: true,
      cell: (check) => (
        <span className={cn(check.isOutside && !check.isVoid && "font-medium text-destructive")}>
          {signedQuantity(
            Math.round((check.actual - check.standard) * 10_000) / 10_000,
            check.unit,
          )}
          <span className="block">
            {check.variancePct > 0 && "+"}
            {percent(check.variancePct)}
          </span>
        </span>
      ),
    },
    ...(seesCosts
      ? [
          {
            header: "Estimated cost",
            numeric: true,
            cell: (check: PortionCheck) =>
              check.costVariance === null
                ? "Cost missing"
                : `${check.costVariance > 0.004 ? "+" : ""}${pesoExact(check.costVariance)}`,
          },
        ]
      : []),
    { header: "Served by", cell: (check) => check.responsible },
    {
      header: "When",
      cell: (check) => (
        <>
          {formatDateTime(check.checkedAt)}
          <span className="block text-muted-foreground">Checked by {check.checkedBy}</span>
        </>
      ),
    },
    {
      header: "Reason",
      wide: true,
      cell: (check) => (
        <div className="space-y-1.5">
          {check.reason && <p>{check.reason}</p>}
          {check.isVoid ? (
            <RecordStatus label={`Not counted: ${check.voidReason ?? ""}`} />
          ) : (
            check.isOutside && <RecordStatus label="Outside the limit" tone="bad" />
          )}
          {check.canVoid && (
            <ReasonDialog
              title={`Leave out ${check.reference}?`}
              description="Use this for a wrong measurement. It stays on record but no longer counts."
              confirmLabel="Leave it out"
              trigger={
                <Button
                  variant="ghost"
                  className="-ml-3 h-9 text-muted-foreground"
                  aria-label={`Leave out ${check.reference}`}
                >
                  Wrong measurement
                </Button>
              }
              onConfirm={async (reason) => {
                await cancel.mutateAsync({ id: check.id, reason });
                toast.success(`${check.reference} no longer counts.`);
              }}
            />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageIntro
        title="Portion checks"
        description="Weigh a served portion and compare it with the recipe. Checks do not change stock."
      >
        {can("portions.record") && (
          <FormDialog
            title="New portion check"
            trigger={
              <Button className="h-11">
                <Plus aria-hidden="true" /> New portion check
              </Button>
            }
          >
            {(close) => <PortionForm close={close} />}
          </FormDialog>
        )}
      </PageIntro>
      <PortionAlerts alerts={data.alerts} />
      <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
        {branches.length > 1 && (
          <FilterSelect
            label="Branch"
            value={search.branch ?? "all"}
            onChange={(branch) => {
              const { branch: _, ...rest } = search;
              onSearchChange(branch === "all" ? rest : { ...rest, branch });
            }}
            options={[{ value: "all", label: "All branches" }, ...branches]}
          />
        )}
        <DateRangeFilter
          range={range}
          today={today}
          earliestDay={shiftMonth(today, -24)}
          onChange={(next) =>
            onSearchChange({
              ...(search.branch && { branch: search.branch }),
              ...rangeSearch({ from: range.from, to: range.to, ...next }),
            })
          }
        />
      </div>
      {data.checks.length === 0 ? (
        <EmptyNote>No portion checks in this period.</EmptyNote>
      ) : (
        <>
          <p>
            {data.checks.length} {data.checks.length === 1 ? "check" : "checks"}, {flagged} outside
            the limit
          </p>
          <RecordTable
            caption="Portion checks"
            columns={columns}
            rows={data.checks}
            rowKey={(check) => check.id}
          />
        </>
      )}
    </div>
  );
}
