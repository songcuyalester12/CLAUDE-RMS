import { createFileRoute, notFound } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { BatchPage, BatchMissing } from "@/features/recipes/batch-page";
import { batchQuery } from "@/features/recipes/recipes-service";
import { isId } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/recipe-management/batches/$batchId")({
  loader: async ({ context, params }) => {
    if (!isId(params.batchId)) throw notFound();
    const record = await context.queryClient.fetchQuery(batchQuery(params.batchId));
    if (!record) throw notFound();
  },
  head: () =>
    subpageHead("Production batch", "Ingredients used, finished quantity, cost and approval."),
  component: Page,
  errorComponent: RouteError,
  notFoundComponent: BatchMissing,
});
function Page() {
  const { batchId } = Route.useParams();
  return <BatchPage id={batchId} />;
}
