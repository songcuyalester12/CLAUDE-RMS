import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { SelectField } from "@/components/shared/select-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { ingredientsQuery, stockQuery } from "@/features/inventory/inventory-service";
import { useBranches } from "@/features/inventory/use-branches";
import { rulesQuery, suppliersQuery } from "@/features/suppliers/suppliers-service";
import { useRecordAction } from "@/lib/database";
import { manilaToday } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { documentTotals } from "./amounts";
import { emptyLine, LinesEditor, readLines, type DraftLine } from "./lines-editor";
import { saveRequest, type PurchaseRequest } from "./purchasing-service";

const NO_SUPPLIER = "none";

/** A new purchase request, or an unfinished draft. */
export function RequestForm({ request }: { request?: PurchaseRequest }) {
  const navigate = useNavigate();
  const { access } = useAccess();
  const { options: branches, restaurantOf } = useBranches();
  const { data: ingredients } = useSuspenseQuery(ingredientsQuery);
  const { data: suppliers = [] } = useQuery(suppliersQuery);
  const { data: rules = [] } = useQuery(rulesQuery);
  const save = useRecordAction(saveRequest);

  // Sent with the form, so pressing the button twice makes one request.
  const [id] = useState(() => request?.id ?? crypto.randomUUID());
  const [branchId, setBranchId] = useState(
    request?.branchId ?? (branches.length === 1 ? branches[0]?.value : undefined) ?? "",
  );
  const [supplierId, setSupplierId] = useState(request?.supplierId ?? NO_SUPPLIER);
  const [requiredDate, setRequiredDate] = useState(request?.requiredDate ?? "");
  const [reason, setReason] = useState(request?.reason ?? "");
  const [lines, setLines] = useState<DraftLine[]>(() =>
    request && request.lines.length > 0
      ? request.lines.map((line) => ({
          key: line.ingredientId,
          ingredientId: line.ingredientId,
          quantity: String(line.quantity),
          unit: line.unit,
          price: line.unitPrice === null ? "" : String(line.unitPrice),
        }))
      : [emptyLine()],
  );
  const [problem, setProblem] = useState<string | null>(null);

  const restaurantId = restaurantOf(branchId);
  const options = ingredients.filter((item) => item.isActive && item.restaurantId === restaurantId);
  const { data: stock = [] } = useQuery({
    ...stockQuery(branchId, null, null),
    enabled: branchId !== "",
  });
  const low = stock.filter(
    (row) =>
      row.minimum > 0 &&
      (row.status === "low" || row.status === "out") &&
      !lines.some((line) => line.ingredientId === row.ingredientId),
  );
  const { total } = documentTotals(
    lines.map((line) => ({ quantity: Number(line.quantity), price: Number(line.price) })),
    0,
    "none",
    0,
  );

  function submit(send: boolean) {
    setProblem(null);
    if (!branchId) return setProblem("Choose a branch.");
    const ready = readLines(lines, options);
    if (typeof ready === "string") return setProblem(ready);
    if (send && ready.length === 0) return setProblem("Add at least one item.");
    if (send && !requiredDate) return setProblem("Choose when it is needed.");
    if (send && reason.trim().length < 3) return setProblem("Write why it is needed.");
    save
      .mutateAsync({
        id,
        branchId,
        supplierId: supplierId === NO_SUPPLIER ? null : supplierId,
        requiredDate: requiredDate || null,
        reason,
        lines: ready,
        submit: send,
      })
      .then((outcome) => {
        toast.success(
          !send
            ? `${outcome.reference} was saved as a draft.`
            : outcome.status === "approved"
              ? `${outcome.reference} is approved. You can order it now.`
              : `${outcome.reference} was sent for approval.`,
        );
        return navigate({ to: "/purchasing/requests/$requestId", params: { requestId: id } });
      })
      .catch((error: Error) => setProblem(error.message));
  }

  return (
    <form
      className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]"
      onSubmit={(event) => {
        event.preventDefault();
        submit(true);
      }}
    >
      <Panel title="Items" description="Prices here are estimates of what it will cost.">
        {branchId === "" ? (
          <p className="text-muted-foreground">Choose a branch first.</p>
        ) : options.length === 0 ? (
          <p className="text-muted-foreground">
            This restaurant has no ingredients yet. Add them in Inventory first.
          </p>
        ) : (
          <>
            {low.length > 0 && (
              <Button
                type="button"
                variant="outline"
                className="mb-4 h-auto min-h-11 w-fit bg-card text-left whitespace-normal"
                onClick={() =>
                  setLines([
                    ...lines.filter((line) => line.ingredientId),
                    ...low.map((row) => emptyLine(row.ingredientId)),
                  ])
                }
              >
                Add {low.length} low-stock {low.length === 1 ? "item" : "items"}
              </Button>
            )}
            <LinesEditor
              lines={lines}
              onChange={setLines}
              options={options}
              branchId={branchId}
              alertPct={
                rules.find((rule) => rule.restaurantId === restaurantId)?.priceAlertPct ?? 10
              }
            />
          </>
        )}
      </Panel>
      <Panel title="Request">
        <div className="space-y-4">
          {branches.length > 1 && (
            <SelectField
              label="Branch"
              value={branchId}
              options={branches}
              placeholder="Choose a branch"
              onChange={(next) => {
                setBranchId(next);
                if (restaurantOf(next) !== restaurantId) {
                  setLines([emptyLine()]);
                  setSupplierId(NO_SUPPLIER);
                }
              }}
            />
          )}
          <SelectField
            label="Preferred supplier"
            value={supplierId}
            disabled={!branchId}
            onChange={setSupplierId}
            options={[
              { value: NO_SUPPLIER, label: "No preference" },
              ...suppliers
                .filter((item) => item.isActive && item.restaurantId === restaurantId)
                .map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
          <FormField
            label="Needed by"
            type="date"
            min={manilaToday()}
            value={requiredDate}
            onChange={(event) => setRequiredDate(event.target.value)}
          />
          <TextAreaField
            label="Reason for buying"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <p className="flex items-baseline justify-between border-t pt-4">
            <span>Estimated total</span>
            <strong className="text-xl font-semibold tabular-nums">{pesoExact(total)}</strong>
          </p>
          <FormError message={problem} />
          <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
            {save.isPending
              ? "Saving…"
              : access.role === "owner"
                ? "Approve this request"
                : "Send for approval"}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full bg-card"
            disabled={save.isPending}
            onClick={() => submit(false)}
          >
            Save as draft
          </Button>
        </div>
      </Panel>
    </form>
  );
}
