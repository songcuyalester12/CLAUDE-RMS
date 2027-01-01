import { createFileRoute, notFound } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { SupplierMissing, SupplierPage } from "@/features/suppliers/supplier-page";
import { billsQuery, suppliersQuery } from "@/features/suppliers/suppliers-service";
import { subpageHead } from "@/lib/page-head";
import { isId } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/suppliers/$supplierId")({
  loader: async ({ context, params }) => {
    if (!isId(params.supplierId)) throw notFound();
    await Promise.all([
      context.queryClient.ensureQueryData(suppliersQuery),
      context.queryClient.ensureQueryData(billsQuery(params.supplierId)),
    ]);
  },
  head: () => subpageHead("Supplier", "Contact details, balance and purchase history."),
  component: Page,
  errorComponent: RouteError,
  notFoundComponent: SupplierMissing,
});

function Page() {
  const { supplierId } = Route.useParams();
  return <SupplierPage id={supplierId} />;
}
