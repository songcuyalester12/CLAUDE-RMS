import { createFileRoute } from "@tanstack/react-router";

import { movementTypes } from "@/config/inventory";
import type { MovementFilters } from "@/features/inventory/inventory-service";
import { MovementsPage } from "@/features/inventory/movements-page";
import { subpageHead } from "@/lib/page-head";
import { idParams } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/inventory/movements")({
  validateSearch: (search: Record<string, unknown>): MovementFilters => {
    const type = movementTypes.find((item) => item.id === search["type"])?.id;
    return { ...idParams(search, ["branch", "location", "ingredient"]), ...(type && { type }) };
  },
  head: () => subpageHead("Stock movements", "The permanent record of every stock change."),
  component: Page,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <MovementsPage
      search={search}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
