import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { BillsPage } from "@/features/suppliers/bills-page";
import type { DocumentSearch } from "@/features/purchasing/requests-page";
import { billsQuery } from "@/features/suppliers/suppliers-service";
import { subpageHead } from "@/lib/page-head";
import { idParams, textParams } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/suppliers/bills")({
  validateSearch: (search: Record<string, unknown>): DocumentSearch => ({
    ...textParams(search, ["q", "status"]),
    ...idParams(search, ["branch"]),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(billsQuery(null)),
  head: () => subpageHead("Supplier bills", "What is owed to each supplier and when it is due."),
  component: Page,
  errorComponent: RouteError,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <BillsPage
      search={search}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
