import { useQuery } from "@tanstack/react-query";
import { Plus, SlidersHorizontal, UtensilsCrossed } from "lucide-react";
import { useState } from "react";

import { FormDialog } from "@/components/shared/form-dialog";
import { EmptyNote } from "@/components/shared/page-intro";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { photosQuery } from "@/features/menu/menu-service";
import { pesoExact } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CategoryDialog } from "./category-dialog";
import { arrange } from "./category-layout";
import { categoryLayoutQuery, dishName, type SellableSize } from "./pos-service";
import { promoPercent, readShowPhotos, writeShowPhotos } from "./pos-view";

const chip =
  "h-11 shrink-0 rounded-full border px-4 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden";

/** Every dish on sale, by category. One tap adds one serving. */
export function MenuPicker({
  dishes,
  search,
  picked,
  onPick,
  onSoldOut,
  leftOf,
  branchId,
  allCategories,
}: {
  dishes: readonly SellableSize[];
  search: string;
  branchId: string;
  /** Every category on the menu; only given to those who may arrange them. */
  allCategories?: readonly string[] | undefined;
  /** Servings of each size already on the order. */
  picked: ReadonlyMap<string, number>;
  /** Servings that can still be added. Null when the dish is not counted. */
  leftOf: (dish: SellableSize) => number | null;
  onPick: (dish: SellableSize) => void;
  /** Only for staff who may mark a dish sold out. */
  onSoldOut?: (dish: SellableSize) => void;
}) {
  const [marking, setMarking] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [photos, setPhotos] = useState(readShowPhotos);
  // No empty picture boxes when no dish has a picture yet.
  const pictured = photos && dishes.some((dish) => dish.imagePath);
  const { data: urls = {} } = useQuery({
    ...photosQuery(dishes.flatMap((dish) => dish.imagePath ?? [])),
    enabled: photos,
  });
  const { data: layout = [] } = useQuery(categoryLayoutQuery(branchId));
  const categories = arrange([...new Set(dishes.map((dish) => dish.category))], layout)
    .filter((entry) => !entry.hidden)
    .map((entry) => entry.name);
  const category = chosen && categories.includes(chosen) ? chosen : null;
  const wanted = search.trim().toLowerCase();
  // Typing a name looks through every category.
  const shown = dishes.filter((dish) =>
    wanted
      ? dishName(dish).toLowerCase().includes(wanted)
      : category === null || dish.category === category,
  );

  if (dishes.length === 0) {
    return (
      <EmptyNote>
        Nothing is on sale yet. Add dishes and approve their prices in Menu Management.
      </EmptyNote>
    );
  }
  return (
    <div className="min-w-0 space-y-2">
      <div className="sticky top-0 z-10 flex items-center gap-2 bg-background py-1">
        <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
          {[null, ...categories].map((name) => (
            <button
              key={name ?? "all"}
              type="button"
              className={cn(
                chip,
                category === name ? "border-brand bg-brand text-white" : "bg-card",
              )}
              aria-pressed={category === name}
              onClick={() => setChosen(name)}
            >
              {name ?? "All items"}
            </button>
          ))}
        </div>
        {marking ? (
          <Button className="h-11" onClick={() => setMarking(false)}>
            Done marking
          </Button>
        ) : (
          <FormDialog
            title="Menu options"
            trigger={
              <Button variant="outline" className="size-11 bg-card p-0" aria-label="Menu options">
                <SlidersHorizontal aria-hidden="true" />
              </Button>
            }
          >
            {(close) => (
              <div className="grid gap-3">
                <div className="flex h-11 items-center gap-2">
                  <Switch
                    id="show-photos"
                    className="data-[state=checked]:bg-brand"
                    checked={photos}
                    onCheckedChange={(next) => {
                      setPhotos(next);
                      writeShowPhotos(next);
                    }}
                  />
                  <Label htmlFor="show-photos">Show photos</Label>
                </div>
                {onSoldOut && (
                  <Button
                    variant="outline"
                    className="h-11 bg-card"
                    onClick={() => {
                      setMarking(true);
                      close();
                    }}
                  >
                    Mark sold out
                  </Button>
                )}
                {allCategories && (
                  <CategoryDialog branchId={branchId} names={allCategories} layout={layout} />
                )}
              </div>
            )}
          </FormDialog>
        )}
      </div>
      {marking && (
        <p className="text-sm font-medium text-warning">
          Tap a dish to mark it sold out, or to put it back.
        </p>
      )}
      {shown.length === 0 && <EmptyNote>No dish has that name.</EmptyNote>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2">
        {shown.map((dish) => {
          const left = leftOf(dish);
          const none = dish.soldOut || left === 0;
          const count = picked.get(dish.sizeId) ?? 0;
          const off = promoPercent(dish);
          const url = dish.imagePath ? urls[dish.imagePath] : undefined;
          const badges = (
            <>
              {off > 0 && (
                <span className="rounded-full bg-pos-action px-2 py-0.5 text-xs font-semibold text-white">
                  Promo -{off}%
                </span>
              )}
              {left !== null && left > 0 && !dish.soldOut && (
                <span
                  className="ml-auto rounded-full border border-brand/30 bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand tabular-nums"
                  aria-label={`${left} left`}
                >
                  {left} left
                </span>
              )}
            </>
          );
          return (
            <button
              key={dish.sizeId}
              type="button"
              className={cn(
                "flex flex-col overflow-hidden rounded-xl border bg-card text-left shadow-xs hover:border-brand focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden disabled:opacity-60",
                count > 0 && "border-brand ring-2 ring-brand/40",
              )}
              disabled={none && !marking}
              onClick={() => (marking ? onSoldOut?.(dish) : onPick(dish))}
            >
              {pictured && (
                <span className="relative flex aspect-[4/3] w-full items-center justify-center border-b bg-muted/40">
                  {url ? (
                    <img src={url} alt="" className="absolute inset-0 size-full object-cover" />
                  ) : (
                    <UtensilsCrossed
                      className="size-8 text-muted-foreground/50"
                      aria-hidden="true"
                    />
                  )}
                  <span className="absolute inset-x-2 top-2 flex items-start gap-1">{badges}</span>
                </span>
              )}
              <span className="flex min-h-28 w-full flex-1 flex-col gap-1 p-2.5">
                {!pictured && <span className="flex gap-1 empty:hidden">{badges}</span>}
                <span className="font-medium">{dishName(dish)}</span>
                {none && <span className="text-sm font-semibold text-destructive">Sold out</span>}
                <span className="mt-auto flex items-end justify-between gap-2">
                  <span>
                    <span className="text-lg font-bold">{pesoExact(dish.price)}</span>
                    {off > 0 && (
                      <s className="ml-2 text-sm text-muted-foreground">
                        {pesoExact(dish.regularPrice!)}
                      </s>
                    )}
                  </span>
                  <span
                    className={cn(
                      "flex h-8 min-w-8 items-center justify-center rounded-lg border px-1 font-semibold tabular-nums",
                      count > 0 ? "border-brand bg-brand text-white" : "text-brand",
                    )}
                  >
                    {count > 0 ? count : <Plus className="size-4" aria-hidden="true" />}
                  </span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
