import { percent, pesoExact, unitCost, type StockUnit } from "@/lib/format";
import { percentChange } from "./amounts";

interface PriceCheckProps {
  price: number;
  unit: StockUnit;
  unitFactor: number;
  baseUnit: StockUnit;
  last: { price: number; usual: number } | null;
  alertPct: number;
}

/** A price beside what is usually paid, compared per stock unit. */
export function PriceCheck({ price, unit, unitFactor, baseUnit, last, alertPct }: PriceCheckProps) {
  const base = price / unitFactor;
  const rise = last ? percentChange(last.usual, base) : 0;
  return (
    <>
      <span className="block font-medium">
        {pesoExact(price)} per {unit}
      </span>
      {unit !== baseUnit && (
        <span className="block text-xs text-muted-foreground">{unitCost(base, baseUnit)}</span>
      )}
      <span className="block text-xs text-muted-foreground">
        {last ? `Usually ${unitCost(last.usual, baseUnit)}` : "Never bought before"}
      </span>
      {rise > alertPct && (
        <strong className="block text-xs font-semibold text-destructive">
          {percent(rise)} above the usual price
        </strong>
      )}
    </>
  );
}
