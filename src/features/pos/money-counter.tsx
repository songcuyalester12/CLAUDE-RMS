/** Type how many of each bill and coin; the total fills the counted amount and can be printed. */
import { useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAccess } from "@/features/access/access-context";
import { print, usePrinter } from "@/features/printing/printer";
import { pesoExact } from "@/lib/format";
import { countSlip, countTotal, denominationName, denominations, type Counts } from "./money-count";

export function MoneyCounter({
  title,
  expected,
  onTotal,
}: {
  /** What is being counted, printed on the slip. */
  title: string;
  expected: number;
  onTotal: (total: number) => void;
}) {
  const { access } = useAccess();
  const { connected } = usePrinter();
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<Counts>({});
  const [at, setAt] = useState(() => new Date());
  const total = countTotal(counts);
  const rows = countSlip({
    restaurant: access.branches[0]?.restaurantName ?? "",
    title,
    by: access.fullName,
    at,
    counts,
    expected,
  });

  function type(value: number, typed: string) {
    const next = { ...counts, [String(value)]: typed };
    setCounts(next);
    setAt(new Date());
    onTotal(countTotal(next));
  }

  function printCount() {
    if (connected) {
      void print(rows).catch((error: Error) => toast.error(error.message));
      return;
    }
    // Only this slip goes on the paper, not a report that is also on the page.
    document.body.dataset["print"] = "count";
    window.addEventListener("afterprint", () => delete document.body.dataset["print"], {
      once: true,
    });
    window.print();
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full bg-card"
        onClick={() => setOpen(true)}
      >
        Count bills and coins
      </Button>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <p className="text-sm font-medium">How many of each?</p>
      {denominations.map((value) => {
        const count = Number(counts[String(value)] ?? 0);
        return (
          <label key={value} className="grid grid-cols-[1fr_6rem_1fr] items-center gap-2">
            <span>₱{value < 1 ? "0.25" : denominationName(value)}</span>
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              className="h-11 text-center"
              aria-label={`How many ${denominationName(value)}`}
              value={counts[String(value)] ?? ""}
              onChange={(event) => type(value, event.target.value)}
            />
            <span className="text-right tabular-nums">
              {Number.isInteger(count) && count > 0 ? pesoExact(value * count) : ""}
            </span>
          </label>
        );
      })}
      <p className="flex justify-between border-t pt-2 text-lg font-semibold">
        <span>Total</span>
        <span>{pesoExact(total)}</span>
      </p>
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full bg-card"
        disabled={total === 0}
        onClick={printCount}
      >
        Print money count
      </Button>
      {total > 0 &&
        createPortal(
          <div className="print-slip count-slip">
            {rows.map((row, index) =>
              row === "rule" ? (
                <hr key={index} />
              ) : "left" in row ? (
                <p
                  key={index}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontWeight: row.bold ? 700 : 400,
                  }}
                >
                  <span>{row.left}</span>
                  <span>{row.right}</span>
                </p>
              ) : (
                <p
                  key={index}
                  style={{
                    textAlign: row.center ? "center" : "left",
                    fontWeight: row.bold ? 700 : 400,
                    minHeight: "1.2em",
                  }}
                >
                  {row.text}
                </p>
              ),
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
