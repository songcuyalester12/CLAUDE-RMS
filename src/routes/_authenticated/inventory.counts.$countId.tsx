import { createFileRoute, notFound } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { CountMissing, CountPage } from "@/features/inventory/count-page";
import { countQuery } from "@/features/inventory/inventory-service";
import { subpageHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/inventory/counts/$countId")({
  loader: async ({ context, params }) => {
    if (!/^[0-9a-f-]{36}$/i.test(params.countId)) throw notFound();
    // Always fresh: the sheet copies these quantities into its form when it opens.
    const count = await context.queryClient.fetchQuery(countQuery(params.countId));
    if (!count) throw notFound();
  },
  head: () => subpageHead("Stock count", "Count real stock and compare it with the records."),
  component: Page,
  errorComponent: RouteError,
  notFoundComponent: CountMissing,
});

function Page() {
  const { countId } = Route.useParams();
  return <CountPage id={countId} />;
}
