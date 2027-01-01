import { useState } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { profitability } from "@/features/costing/profit";
import type { CostRow } from "@/features/costing/use-menu-costs";
import { useRecordAction } from "@/lib/database";
import { percent, pesoExact } from "@/lib/format";
import { requestPrices, type MenuItem } from "./menu-service";

/** New prices for one branch, with what each would mean for the food cost before it is sent. */
export function PriceForm({
  item,
  branchId,
  costs,
  close,
}: {
  item: MenuItem;
  branchId: string;
  costs: readonly CostRow[];
  close: () => void;
}) {
  const { access } = useAccess();
  const save = useRecordAction(requestPrices);
  const place = item.branches.find((entry) => entry.branchId === branchId);
  const tax = access.branches.find((branch) => branch.id === branchId)?.tax;
  const [id] = useState(() => crypto.randomUUID());
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      item.sizes.map((size) => {
        const price = place?.prices[size.id];
        return [size.id, price ? String(price) : ""];
      }),
    ),
  );
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  function submit() {
    setProblem(null);
    const lines = item.sizes.flatMap((size) => {
      const price = Number(prices[size.id]);
      return price > 0 && price !== place?.prices[size.id] ? [{ sizeId: size.id, price }] : [];
    });
    if (lines.length === 0) return setProblem("Enter a new price first.");
    save
      .mutateAsync({ id, itemId: item.id, branchId, reason, prices: lines })
      .then((outcome) => {
        toast.success(
          outcome.status === "approved"
            ? "The new price is active."
            : `${outcome.reference} was sent for approval. The current price stays until then.`,
        );
        close();
      })
      .catch((error: Error) => setProblem(error.message));
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {item.sizes.map((size) => {
        const cost = costs.find((row) => row.sizeId === size.id && row.branchId === branchId);
        const price = Number(prices[size.id]);
        const result =
          cost && tax && price > 0
            ? profitability({
                price,
                tax,
                food: cost.food,
                packaging: cost.packaging,
                targetPct: item.targetPct,
              })
            : null;
        const recommended = cost?.recommendedPrice;
        return (
          <div key={size.id} className="space-y-1.5">
            <FormField
              label={item.sizes.length > 1 ? `${size.name} (₱)` : "Selling price (₱)"}
              type="number"
              inputMode="decimal"
              min={0.01}
              step={0.01}
              value={prices[size.id] ?? ""}
              onChange={(event) => setPrices({ ...prices, [size.id]: event.target.value })}
            />
            {result?.foodPct != null && result.contribution !== null && (
              <p className="text-sm text-muted-foreground">
                Food cost{" "}
                <strong
                  className={
                    result.overTarget
                      ? "font-medium text-destructive"
                      : "font-medium text-foreground"
                  }
                >
                  {percent(result.foodPct)}
                </strong>
                , target {percent(item.targetPct, 0)}. Left after ingredients and packaging:{" "}
                {pesoExact(result.contribution)}
              </p>
            )}
            {recommended != null && (
              <Button
                type="button"
                variant="outline"
                className="h-10 bg-card"
                onClick={() => setPrices({ ...prices, [size.id]: String(recommended) })}
              >
                Use {pesoExact(recommended)}, which meets the target
              </Button>
            )}
          </div>
        );
      })}
      <TextAreaField
        label="Reason for the change"
        required
        minLength={3}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending
          ? "Saving…"
          : access.role === "owner"
            ? "Set new price"
            : "Send for approval"}
      </Button>
    </form>
  );
}
