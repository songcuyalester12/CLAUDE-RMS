import { createFileRoute, notFound } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { RequestMissing, RequestPage } from "@/features/purchasing/request-page";
import { requestQuery } from "@/features/purchasing/purchasing-service";
import { subpageHead } from "@/lib/page-head";
import { isId } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/purchasing/requests/$requestId")({
  loader: async ({ context, params }) => {
    if (!isId(params.requestId)) throw notFound();
    // Always fresh: forms copy these values when they open.
    const record = await context.queryClient.fetchQuery(requestQuery(params.requestId));
    if (!record) throw notFound();
  },
  head: () => subpageHead("Purchase request", "Items, prices and approval of one request."),
  component: Page,
  errorComponent: RouteError,
  notFoundComponent: RequestMissing,
});

function Page() {
  const { requestId } = Route.useParams();
  return <RequestPage id={requestId} />;
}
