import { useState } from "react";

import { EmptyNote } from "@/components/shared/page-intro";
import { SearchBox } from "@/components/shared/search-box";
import { Button } from "@/components/ui/button";
import { pesoExact } from "@/lib/format";
import { dishName, type SellableSize } from "./pos-service";

/** Every dish on sale, by category. One tap adds one serving. */
export function MenuPicker({
  dishes,
  onPick,
  onSoldOut,
  leftOf,
}: {
  dishes: readonly SellableSize[];
  /** Servings that can still be added. Null when the dish is not counted. */
  leftOf: (dish: SellableSize) => number | null;
  onPick: (dish: SellableSize) => void;
  /** Only for staff who may mark a dish sold out. */
  onSoldOut?: (dish: SellableSize) => void;
}) {
  const [marking, setMarking] = useState(false);
  const [search, setSearch] = useState("");
  const shown = dishes.filter((dish) =>
    dishName(dish).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const categories = [...new Set(shown.map((dish) => dish.category))];

  if (dishes.length === 0) {
    return (
      <EmptyNote>
        Nothing is on sale yet. Add dishes and approve their prices in Menu Management.
      </EmptyNote>
    );
  }
  return (
    <div className="min-w-0 space-y-4">
      <SearchBox placeholder="Dish name" value={search} onChange={setSearch} />
      {onSoldOut && (
        <Button
          variant={marking ? "default" : "outline"}
          className="h-11"
          aria-pressed={marking}
          onClick={() => setMarking(!marking)}
        >
          {marking ? "Done marking" : "Mark sold out"}
        </Button>
      )}
      {marking && (
        <p className="text-sm font-medium text-warning">
          Tap a dish to mark it sold out, or to put it back.
        </p>
      )}
      {categories.map((category) => (
        <section key={category} className="space-y-2">
          <h2 className="font-semibold">{category}</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {shown
              .filter((dish) => dish.category === category)
              .map((dish) => {
                const left = leftOf(dish);
                const none = dish.soldOut || left === 0;
                return (
                  <button
                    key={dish.sizeId}
                    type="button"
                    className="relative min-h-16 rounded-lg border bg-card p-3 text-left hover:border-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden disabled:opacity-60"
                    disabled={none && !marking}
                    onClick={() => (marking ? onSoldOut?.(dish) : onPick(dish))}
                  >
                    {left !== null && left > 0 && !dish.soldOut && (
                      <span
                        className="absolute top-1 right-1 rounded-full bg-secondary px-2 text-xs font-semibold tabular-nums"
                        aria-label={`${left} left`}
                      >
                        {left}
                      </span>
                    )}
                    <span
                      className={left === null ? "block font-medium" : "block pr-8 font-medium"}
                    >
                      {dishName(dish)}
                    </span>
                    {none && (
                      <span className="block text-sm font-semibold text-destructive">Sold out</span>
                    )}
                    <span className="text-sm text-muted-foreground">
                      {pesoExact(dish.price)}
                      {dish.regularPrice !== null && dish.regularPrice > dish.price && (
                        <s className="ml-2">{pesoExact(dish.regularPrice)}</s>
                      )}
                    </span>
                  </button>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}
