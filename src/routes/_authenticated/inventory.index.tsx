import { createFileRoute } from "@tanstack/react-router";

import { StockPage, type StockSearch } from "@/features/inventory/stock-page";
import { idParams, textParams } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/inventory/")({
  validateSearch: (search: Record<string, unknown>): StockSearch => ({
    ...textParams(search, ["q", "category", "status", "period"]),
    ...idParams(search, ["branch", "location"]),
  }),
  component: Page,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <StockPage
      search={search}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
