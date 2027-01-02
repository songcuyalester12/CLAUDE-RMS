import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { pesoExact } from "@/lib/format";
import { cn } from "@/lib/utils";

const notes = [100, 200, 500, 1000];

/** The cash handed over, with the usual notes one tap away, and the change. */
export function CashPanel({
  total,
  value,
  onChange,
}: {
  total: number;
  value: string;
  onChange: (value: string) => void;
}) {
  const change = Math.round((Number(value) - total) * 100) / 100;
  const chip = (label: string, amount: number) => (
    <Button
      key={label}
      variant="outline"
      className={cn(
        "h-11 flex-1 bg-card px-1",
        value === String(amount) && "border-brand bg-brand-soft text-brand",
      )}
      aria-pressed={value === String(amount)}
      onClick={() => onChange(String(amount))}
    >
      {label}
    </Button>
  );
  return (
    <>
      <div className="flex gap-1.5" role="group" aria-label="Cash received">
        {chip("Exact", total)}
        {notes.map((note) => chip(`₱${note.toLocaleString("en-PH")}`, note))}
      </div>
      <div className="flex items-center gap-2">
        <Input
          type="number"
          inputMode="decimal"
          min={0}
          step={0.01}
          aria-label="Cash received (₱)"
          placeholder="Cash received"
          className="h-11 w-40 bg-card text-base"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <p className="ml-auto font-semibold" aria-live="polite">
          {value !== "" && (
            <>
              {change < 0 ? "Short " : "Change "}
              <span className={cn("text-xl", change < 0 ? "text-destructive" : "text-brand")}>
                {pesoExact(Math.abs(change))}
              </span>
            </>
          )}
        </p>
      </div>
    </>
  );
}
