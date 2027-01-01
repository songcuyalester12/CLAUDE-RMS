import { Link } from "@tanstack/react-router";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { RecordStatus } from "@/components/shared/record-status";
import { RecordTable, type RecordColumn } from "@/components/shared/record-table";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { formatDay } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { PaymentForm } from "./payment-form";
import type { Bill } from "./suppliers-service";

/** Supplier bills with their due dates and what is still owed. Each one can be paid from here. */
export function BillTable({ bills, showSupplier }: { bills: Bill[]; showSupplier: boolean }) {
  const { can } = useAccess();
  const { labelOf, options: branches } = useBranches();
  const columns: RecordColumn<Bill>[] = [
    {
      header: "Bill",
      wide: true,
      cell: (bill) => (
        <>
          {showSupplier && <span className="block font-medium">{bill.supplier}</span>}
          <Link
            to="/stock-receiving/deliveries/$deliveryId"
            params={{ deliveryId: bill.id }}
            className="underline underline-offset-4"
          >
            {bill.documentNo}
          </Link>
          <span className="block text-muted-foreground">
            {bill.reference}, {bill.orderReference}
            {branches.length > 1 && `, ${labelOf(bill.branchId)}`}
          </span>
        </>
      ),
    },
    { header: "Dated", cell: (bill) => formatDay(bill.documentDate) },
    { header: "Due", cell: (bill) => formatDay(bill.dueDate) },
    { header: "Total", numeric: true, cell: (bill) => pesoExact(bill.total) },
    { header: "Paid", numeric: true, cell: (bill) => pesoExact(bill.paid) },
    {
      header: "Still owed",
      numeric: true,
      cell: (bill) => (
        <>
          <span className="block font-medium">{pesoExact(bill.outstanding)}</span>
          {bill.waiting > 0 && (
            <span className="block text-xs text-muted-foreground">
              {pesoExact(bill.waiting)} being paid
            </span>
          )}
        </>
      ),
    },
    {
      header: "Status",
      cell: (bill) =>
        bill.outstanding === 0 ? (
          <RecordStatus label="Paid" tone="good" />
        ) : bill.overdue ? (
          <RecordStatus label="Overdue" tone="bad" />
        ) : bill.paid > 0 ? (
          <RecordStatus label="Partly paid" tone="waiting" />
        ) : (
          <RecordStatus label="Unpaid" />
        ),
    },
    ...(can("payments.record")
      ? ([
          {
            header: "Pay",
            wide: true,
            cell: (bill) =>
              bill.payable > 0 && (
                <FormDialog
                  title={`Pay ${bill.supplier}`}
                  trigger={
                    <Button
                      variant="outline"
                      className="h-10 bg-card"
                      aria-label={`Pay ${bill.documentNo}`}
                    >
                      Pay
                    </Button>
                  }
                >
                  {(close) => (
                    <PaymentForm
                      bill={bill}
                      onSaved={(message) => {
                        toast.success(message);
                        close();
                      }}
                    />
                  )}
                </FormDialog>
              ),
          },
        ] satisfies RecordColumn<Bill>[])
      : []),
  ];
  return (
    <RecordTable
      caption="Supplier bills"
      columns={columns}
      rows={bills}
      rowKey={(bill) => bill.id}
    />
  );
}
