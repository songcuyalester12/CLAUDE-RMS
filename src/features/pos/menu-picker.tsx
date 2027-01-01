import { useState } from "react";

import { EmptyNote } from "@/components/shared/page-intro";
import { SearchBox } from "@/components/shared/search-box";
import { pesoExact } from "@/lib/format";
import { dishName, type SellableSize } from "./pos-service";

/** Every dish on sale, by category. One tap adds one serving. */
export function MenuPicker({
  dishes,
  onPick,
}: {
  dishes: readonly SellableSize[];
  onPick: (dish: SellableSize) => void;
}) {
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
      {categories.map((category) => (
        <section key={category} className="space-y-2">
          <h2 className="font-semibold">{category}</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {shown
              .filter((dish) => dish.category === category)
              .map((dish) => (
                <button
                  key={dish.sizeId}
                  type="button"
                  className="min-h-16 rounded-lg border bg-card p-3 text-left hover:border-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                  onClick={() => onPick(dish)}
                >
                  <span className="block font-medium">{dishName(dish)}</span>
                  <span className="text-sm text-muted-foreground">
                    {pesoExact(dish.price)}
                    {dish.regularPrice !== null && dish.regularPrice > dish.price && (
                      <s className="ml-2">{pesoExact(dish.regularPrice)}</s>
                    )}
                  </span>
                </button>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}
