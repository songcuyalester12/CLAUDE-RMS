import { pesoExact } from "@/lib/format";
import type { OptionGroup } from "./dish-options";

/** One row of big buttons for each question about a dish. Tapping an answer picks it. */
export function OptionButtons({
  groups,
  chosen,
  onChange,
}: {
  groups: readonly OptionGroup[];
  chosen: readonly string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <fieldset key={group.label} className="space-y-1.5">
          <legend className="text-sm font-semibold">{group.label} (choose one)</legend>
          <div className="grid grid-cols-2 gap-2">
            {group.options.map((option) => {
              const on = chosen.includes(option.id);
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={on}
                  disabled={option.soldOut}
                  className={`min-h-12 rounded-lg border px-2 py-1 font-semibold disabled:opacity-40 ${
                    on ? "border-2 border-primary bg-primary/10" : "bg-card"
                  }`}
                  onClick={() =>
                    onChange([
                      ...chosen.filter((id) => !group.options.some((other) => other.id === id)),
                      option.id,
                    ])
                  }
                >
                  {option.name}
                  {option.extra > 0 && (
                    <span className="block text-sm font-normal">+{pesoExact(option.extra)}</span>
                  )}
                  {option.soldOut && <span className="block text-sm font-normal">Sold out</span>}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
