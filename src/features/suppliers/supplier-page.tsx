import { useSuspenseQuery } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormDialog } from "@/components/shared/form-dialog";
import { EmptyNote } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { Facts, RecordHeader, RecordMissing } from "@/components/shared/record-page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { termsText } from "@/config/purchasing";
import { useAccess } from "@/features/access/access-context";
import { useRecordAction } from "@/lib/database";
import { pesoExact } from "@/lib/format";
import { BillTable } from "./bill-table";
import { SupplierForm } from "./supplier-form";
import { billsQuery, setSupplierActive, suppliersQuery } from "./suppliers-service";

const back = { to: "/suppliers", label: "All suppliers" } as const;

export function SupplierMissing() {
  return <RecordMissing what="Supplier" back={back} />;
}

export function SupplierPage({ id }: { id: string }) {
  const { access, can } = useAccess();
  const { data: suppliers } = useSuspenseQuery(suppliersQuery);
  const { data: bills } = useSuspenseQuery(billsQuery(id));
  const setActive = useRecordAction(setSupplierActive);
  const supplier = suppliers.find((item) => item.id === id);
  if (!supplier) return <SupplierMissing />;

  const bought = bills.reduce((sum, bill) => sum + bill.total, 0);

  function change(isActive: boolean) {
    setActive
      .mutateAsync({ id, isActive })
      .then(() => toast.success(isActive ? "Supplier reactivated." : "Supplier deactivated."))
      .catch((error: Error) => toast.error(error.message));
  }

  return (
    <div className="max-w-6xl space-y-5">
      <RecordHeader
        back={back}
        title={supplier.name}
        status={<StatusBadge active={supplier.isActive} />}
        actions={
          can("suppliers.manage") && (
            <>
              <FormDialog
                title={`Edit ${supplier.name}`}
                trigger={
                  <Button variant="outline" className="h-11 bg-card">
                    <Pencil aria-hidden="true" /> Edit
                  </Button>
                }
              >
                {(close) => (
                  <SupplierForm
                    supplier={supplier}
                    onSaved={() => {
                      toast.success("Supplier saved.");
                      close();
                    }}
                  />
                )}
              </FormDialog>
              {supplier.isActive ? (
                <ConfirmDialog
                  title={`Deactivate ${supplier.name}?`}
                  description="It can no longer be chosen for new purchases. Its history and unpaid bills stay."
                  confirmLabel="Deactivate"
                  onConfirm={() => change(false)}
                  trigger={
                    <Button
                      variant="ghost"
                      className="h-11 text-destructive hover:text-destructive"
                      disabled={setActive.isPending}
                    >
                      Deactivate
                    </Button>
                  }
                />
              ) : (
                <Button
                  variant="outline"
                  className="h-11 bg-card"
                  disabled={setActive.isPending}
                  onClick={() => change(true)}
                >
                  Reactivate
                </Button>
              )}
            </>
          )
        }
      >
        <p>
          {supplier.code}.{" "}
          {
            access.branches.find((branch) => branch.restaurantId === supplier.restaurantId)
              ?.restaurantName
          }
        </p>
      </RecordHeader>
      <Panel title="Details">
        <Facts
          facts={[
            { label: "Contact person", value: supplier.contactPerson ?? "None" },
            {
              label: "Contact number",
              value: supplier.phone ? (
                <a href={`tel:${supplier.phone}`} className="underline underline-offset-4">
                  {supplier.phone}
                </a>
              ) : (
                "None"
              ),
            },
            { label: "Address", value: supplier.address ?? "None" },
            { label: "Payment terms", value: termsText(supplier.paymentTermsDays) },
            {
              label: "Products supplied",
              value: supplier.products.map((item) => item.name).join(", ") || "None yet",
            },
            supplier.balance !== null && {
              label: "Outstanding balance",
              value: (
                <>
                  {pesoExact(supplier.balance)}
                  {(supplier.overdue ?? 0) > 0 && (
                    <span className="block text-sm text-destructive">
                      {pesoExact(supplier.overdue ?? 0)} overdue
                    </span>
                  )}
                </>
              ),
            },
          ]}
        />
      </Panel>
      {supplier.balance !== null && (
        <section aria-labelledby="history" className="space-y-3">
          <h2 id="history" className="text-lg font-semibold">
            Purchase history
          </h2>
          {bills.length === 0 ? (
            <EmptyNote>Nothing was bought from this supplier yet.</EmptyNote>
          ) : (
            <>
              <p className="text-muted-foreground">
                {bills.length} {bills.length === 1 ? "delivery" : "deliveries"} worth{" "}
                {pesoExact(bought)}
              </p>
              <BillTable
                bills={[...bills].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))}
                showSupplier={false}
              />
            </>
          )}
        </section>
      )}
    </div>
  );
}
