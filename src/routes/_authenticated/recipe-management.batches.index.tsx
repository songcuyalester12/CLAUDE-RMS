import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { BatchesPage } from "@/features/recipes/batches-page";
import type { DocumentSearch } from "@/features/purchasing/requests-page";
import { batchesQuery } from "@/features/recipes/recipes-service";
import { idParams, textParams } from "@/lib/search-params";
export const Route = createFileRoute("/_authenticated/recipe-management/batches/")({
  validateSearch: (search: Record<string, unknown>): DocumentSearch => ({
    ...textParams(search, ["q", "status"]),
    ...idParams(search, ["branch"]),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(batchesQuery),
  head: () =>
    subpageHead("Batches", "Recorded production of sauces, rice and other prepared items."),
  component: Page,
  errorComponent: RouteError,
});
function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <BatchesPage
      search={search}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
