import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { SuppliersPage, type SupplierSearch } from "@/features/suppliers/suppliers-page";
import { suppliersQuery } from "@/features/suppliers/suppliers-service";
import { idParams, textParams } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/suppliers/")({
  validateSearch: (search: Record<string, unknown>): SupplierSearch => ({
    ...textParams(search, ["q", "show"]),
    ...idParams(search, ["restaurant"]),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(suppliersQuery),
  component: Page,
  errorComponent: RouteError,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <SuppliersPage
      search={search}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
