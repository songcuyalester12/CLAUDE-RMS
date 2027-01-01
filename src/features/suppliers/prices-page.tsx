import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { FormDialog } from "@/components/shared/form-dialog";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordTable } from "@/components/shared/record-table";
import { SearchBox } from "@/components/shared/search-box";
import { Button } from "@/components/ui/button";
import { useBranches } from "@/features/inventory/use-branches";
import { percentChange } from "@/features/purchasing/amounts";
import { formatDateTime } from "@/lib/dates";
import { exactQuantity, percent, unitCost } from "@/lib/format";
import { pricesQuery, type IngredientPrice } from "./suppliers-service";

export function PricesPage({
  text = "",
  onTextChange,
}: {
  text: string | undefined;
  onTextChange: (text: string | undefined) => void;
}) {
  const { labelOf, options: branches } = useBranches();
  const { data: prices } = useSuspenseQuery(pricesQuery);
  const wanted = text.trim().toLowerCase();
  const shown = prices.filter((item) =>
    `${item.name} ${item.code} ${item.suppliers.map((supplier) => supplier.name).join(" ")}`
      .toLowerCase()
      .includes(wanted),
  );
  return (
    <div className="space-y-5">
      <PageIntro
        title="Supplier prices"
        description="What accepted deliveries really cost after discount and tax, always per stock unit."
      />
      <SearchBox
        value={text}
        onChange={(next) => onTextChange(next || undefined)}
        placeholder="Ingredient or supplier"
      />
      {shown.length === 0 ? (
        <EmptyNote>
          {prices.length === 0
            ? "Prices appear here after your first accepted delivery."
            : "No price matches."}
        </EmptyNote>
      ) : (
        <RecordTable
          caption="Purchase prices"
          rows={shown}
          rowKey={(item) => `${item.ingredientId}-${item.branchId}`}
          columns={[
            {
              header: "Ingredient",
              wide: true,
              cell: (item) => (
                <>
                  <span className="block text-base font-medium @4xl:text-sm">{item.name}</span>
                  <span className="block text-muted-foreground">
                    {[item.code, branches.length > 1 && labelOf(item.branchId)]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </>
              ),
            },
            {
              header: "Latest",
              numeric: true,
              cell: (item) => (
                <>
                  <span className="block font-medium">{unitCost(item.latest, item.unit)}</span>
                  {item.alert && item.usual && (
                    <strong className="block font-semibold text-destructive">
                      {percent(percentChange(item.usual, item.latest))} above usual
                    </strong>
                  )}
                </>
              ),
            },
            {
              header: "Previous",
              numeric: true,
              cell: (item) =>
                item.previous === null ? "None" : unitCost(item.previous, item.unit),
            },
            {
              header: "Change",
              numeric: true,
              cell: (item) => (item.previous === null ? "None" : <Change item={item} />),
            },
            {
              header: "Average",
              numeric: true,
              cell: (item) => unitCost(item.average, item.unit),
            },
            { header: "Lowest", numeric: true, cell: (item) => unitCost(item.lowest, item.unit) },
            {
              header: "Suppliers",
              wide: true,
              cell: (item) => (
                <FormDialog
                  title={`Prices of ${item.name}`}
                  description="Lowest latest price first."
                  trigger={
                    <Button
                      variant="outline"
                      className="h-10 bg-card"
                      aria-label={`Compare suppliers of ${item.name}`}
                    >
                      Compare {item.suppliers.length}{" "}
                      {item.suppliers.length === 1 ? "supplier" : "suppliers"}
                    </Button>
                  }
                >
                  {() => <Comparison item={item} />}
                </FormDialog>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}

function Change({ item }: { item: IngredientPrice }) {
  const change = percentChange(item.previous ?? item.latest, item.latest);
  if (Math.abs(change) < 0.05) return "No change";
  return (
    <span className={change > 0 ? "text-destructive" : "text-success"}>
      {change > 0 ? "+" : ""}
      {percent(change)}
    </span>
  );
}

function Comparison({ item }: { item: IngredientPrice }) {
  return (
    <div className="space-y-6">
      <ul className="divide-y rounded-md border">
        {item.suppliers.map((supplier) => (
          <li key={supplier.id} className="p-3">
            <div className="flex justify-between gap-4">
              <Link
                to="/suppliers/$supplierId"
                params={{ supplierId: supplier.id }}
                className="min-w-0 font-medium underline underline-offset-4"
              >
                {supplier.name}
              </Link>
              <span className="shrink-0 font-semibold tabular-nums">
                {unitCost(supplier.latest, item.unit)}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Average {unitCost(supplier.average, item.unit)}. Lowest{" "}
              {unitCost(supplier.lowest, item.unit)}
            </p>
          </li>
        ))}
      </ul>
      <section aria-labelledby="price-history" className="space-y-2">
        <h3 id="price-history" className="font-semibold">
          Purchases
        </h3>
        <ul className="divide-y">
          {item.history.map((purchase) => (
            <li key={purchase.receiptId} className="flex justify-between gap-4 py-2 text-sm">
              <span className="min-w-0">
                <span className="block">{purchase.supplier}</span>
                <span className="block text-muted-foreground">
                  {formatDateTime(purchase.at)}, {exactQuantity(purchase.quantity, item.unit)}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{unitCost(purchase.price, item.unit)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
