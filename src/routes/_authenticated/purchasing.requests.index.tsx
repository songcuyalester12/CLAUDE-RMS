import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { RequestsPage, type DocumentSearch } from "@/features/purchasing/requests-page";
import { requestsQuery } from "@/features/purchasing/purchasing-service";
import { subpageHead } from "@/lib/page-head";
import { idParams, textParams } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/purchasing/requests/")({
  validateSearch: (search: Record<string, unknown>): DocumentSearch => ({
    ...textParams(search, ["q", "status"]),
    ...idParams(search, ["branch"]),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(requestsQuery),
  head: () => subpageHead("Purchase requests", "Every purchase starts with a request."),
  component: Page,
  errorComponent: RouteError,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <RequestsPage
      search={search}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
