import { TriangleAlert } from "lucide-react";

import { percent, pesoExact } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CostRow } from "./use-menu-costs";

const amount = (value: number | null) => (value === null ? "Not available" : pesoExact(value));
const share = (value: number | null) => (value === null ? "Not available" : percent(value));

/** Everything between the selling price and what is left, for one item in one branch. */
export function CostBreakdown({ row, title }: { row: CostRow; title: string }) {
  const taxed = row.price !== null && row.net !== null && row.price - row.net > 0.004;
  const lines: { label: string; value: string; strong?: boolean; bad?: boolean }[] = [
    ...(taxed ? [{ label: "Price without VAT", value: amount(row.net) }] : []),
    { label: "Food cost", value: amount(row.food) },
    { label: row.item.takeout ? "Packaging, takeout" : "Packaging", value: amount(row.packaging) },
    { label: "Direct product cost", value: amount(row.direct) },
    { label: "Left after direct costs", value: amount(row.contribution), strong: true },
    {
      label: `Food cost percentage, target ${percent(row.targetPct)}`,
      value: share(row.foodPct),
      strong: true,
      bad: row.overTarget,
    },
    { label: "Direct product cost percentage", value: share(row.directPct) },
    {
      label: "Recommended price for the target",
      value: row.recommendedPrice === null ? "Not available" : pesoExact(row.recommendedPrice),
    },
  ];
  return (
    <div className="min-w-0">
      <h3 className="text-sm font-semibold">{title}</h3>
      {row.problem && (
        <p className="mt-2 flex items-start gap-2 text-sm font-medium text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {row.problem}.{row.food === null && " The cost stays blank until this is fixed."}
        </p>
      )}
      <dl className="mt-2 grid gap-x-10 sm:grid-cols-2">
        {lines.map((line) => (
          <div key={line.label} className="flex items-baseline justify-between gap-4 border-b py-2">
            <dt className="text-muted-foreground">{line.label}</dt>
            <dd
              className={cn(
                "text-right tabular-nums",
                line.strong && "font-semibold",
                line.bad && "text-destructive",
              )}
            >
              {line.value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-sm text-muted-foreground">
        From today's ingredient costs and the approved recipe.
        {row.estimated && " A prepared item is out of stock, so its cost comes from its recipe."}
      </p>
    </div>
  );
}
