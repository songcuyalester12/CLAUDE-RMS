import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";

import { DateRangeFilter } from "@/components/shared/date-range-filter";
import { DocumentPreview } from "@/components/shared/document-field";
import { FormDialog } from "@/components/shared/form-dialog";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { downloadCsv } from "@/features/pos/csv";
import { resolveRange, type DashboardSearch } from "@/lib/date-range";
import { addDays, formatDateTime, formatRange, manilaToday } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { CancelExpenseForm, ExpenseForm } from "./expense-forms";
import {
  categoryName,
  expensesCsv,
  expensesQuery,
  methodName,
  totals,
  type ExpenseList,
} from "./expense-service";

export function ExpensesPage() {
  const { access, can } = useAccess();
  const branches = access.branches.filter((branch) => branch.isActive);
  const [branch, setBranch] = useState("");
  const branchId = branch || branches[0]?.id || "";
  const today = manilaToday();
  const earliest = addDays(today, -366);
  const [search, setSearch] = useState<DashboardSearch>({ range: "this-month" });
  const range = resolveRange(search, today, earliest);
  const allowed = can("pos.manage");
  const list = useQuery({
    ...expensesQuery(branchId, range.from, range.to),
    enabled: allowed && branchId !== "",
  });

  if (!allowed) return <EmptyNote>Only the owner or a manager can see expenses.</EmptyNote>;
  const data = list.data;
  return (
    <div className="max-w-5xl space-y-5">
      <PageIntro title="Expenses" description={`Spending, ${formatRange(range.from, range.to)}`}>
        <FormDialog
          title="Add expense"
          trigger={
            <Button className="h-11">
              <Plus aria-hidden="true" /> Add expense
            </Button>
          }
        >
          {(close) => <ExpenseForm branchId={branchId} close={close} />}
        </FormDialog>
        {data && (
          <Button
            variant="outline"
            className="h-11 bg-card"
            onClick={() =>
              downloadCsv(
                `rrms-expenses-${range.from}-to-${range.to}.csv`,
                expensesCsv(data, range.from, range.to),
              )
            }
          >
            Download for Excel
          </Button>
        )}
      </PageIntro>
      <div className="flex flex-wrap items-end gap-3">
        <DateRangeFilter range={range} today={today} earliestDay={earliest} onChange={setSearch} />
        {branches.length > 1 && (
          <SelectField
            label="Branch"
            value={branchId}
            onChange={setBranch}
            options={branches.map((entry) => ({
              value: entry.id,
              label: `${entry.restaurantName}, ${entry.name}`,
            }))}
          />
        )}
      </div>
      {!data ? <EmptyNote>{list.error?.message ?? "Loading…"}</EmptyNote> : <Lists list={data} />}
    </div>
  );
}

function Lists({ list }: { list: ExpenseList }) {
  const { total, byType } = totals(list);
  return (
    <>
      <div className="rounded-lg border bg-card p-4">
        <p className="text-sm text-muted-foreground">Total spent</p>
        <p className="text-2xl font-semibold">{pesoExact(total)}</p>
        {byType.length > 0 && (
          <dl className="mt-3 space-y-1">
            {byType.map(([name, value]) => (
              <div key={name} className="flex justify-between gap-3">
                <dt>{name}</dt>
                <dd className="tabular-nums">{pesoExact(value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      <Panel title="Expenses">
        {list.expenses.length === 0 ? (
          <p className="text-muted-foreground">No expenses in this period.</p>
        ) : (
          <ul className="divide-y">
            {list.expenses.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className={`min-w-0 ${row.cancelled ? "text-muted-foreground" : ""}`}>
                  <p className="font-medium break-words">{row.note}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatRange(row.spentOn, row.spentOn)}, {categoryName(row.category)},{" "}
                    {methodName(row.method)}
                    {row.by && `, by ${row.by}`}
                  </p>
                  {row.cancelled && <p className="text-sm">Cancelled: {row.cancelled}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`font-semibold tabular-nums ${row.cancelled ? "line-through" : ""}`}
                  >
                    {pesoExact(row.amount)}
                  </span>
                  {row.receiptPath && (
                    <FormDialog
                      title="Receipt"
                      trigger={
                        <Button variant="outline" className="h-11 bg-card">
                          Receipt
                        </Button>
                      }
                    >
                      {() => <DocumentPreview path={row.receiptPath!} label="Receipt" />}
                    </FormDialog>
                  )}
                  {!row.cancelled && (
                    <FormDialog
                      title={`Cancel: ${row.note}`}
                      trigger={
                        <Button variant="ghost" className="h-11 text-destructive">
                          Cancel
                        </Button>
                      }
                    >
                      {(close) => <CancelExpenseForm id={row.id} close={close} />}
                    </FormDialog>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Cash taken from the drawer">
        {list.drawer.length === 0 ? (
          <p className="text-muted-foreground">None in this period.</p>
        ) : (
          <ul className="divide-y">
            {list.drawer.map((row) => (
              <li key={row.id} className="flex justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium break-words">{row.reason}</p>
                  <p className="text-sm text-muted-foreground">
                    {categoryName(row.category)}, {formatDateTime(row.at)}
                    {row.by && `, by ${row.by}`}
                  </p>
                </div>
                <span className="font-semibold tabular-nums">{pesoExact(row.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
