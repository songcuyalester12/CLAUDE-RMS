import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";

import { RecordHeader } from "@/components/shared/record-page";
import { RouteError } from "@/components/shared/route-error";
import { OrderForm } from "@/features/purchasing/order-form";
import { requestQuery } from "@/features/purchasing/purchasing-service";
import { RequestMissing } from "@/features/purchasing/request-page";
import { suppliersQuery } from "@/features/suppliers/suppliers-service";
import { subpageHead } from "@/lib/page-head";
import { idParams } from "@/lib/search-params";

/** Always starts from an approved request: /purchasing/orders/new?request=... */
export const Route = createFileRoute("/_authenticated/purchasing/orders/new")({
  validateSearch: (search: Record<string, unknown>): { request?: string } =>
    idParams(search, ["request"]),
  loaderDeps: ({ search }) => ({ request: search.request }),
  loader: async ({ context, deps }) => {
    if (!deps.request) throw notFound();
    const [request] = await Promise.all([
      context.queryClient.fetchQuery(requestQuery(deps.request)),
      context.queryClient.ensureQueryData(suppliersQuery),
    ]);
    if (!request?.canOrder) throw notFound();
    return { requestId: request.id };
  },
  head: () => subpageHead("New purchase order", "Order the items of an approved request."),
  component: Page,
  errorComponent: RouteError,
  notFoundComponent: RequestMissing,
});

function Page() {
  const { requestId } = Route.useLoaderData();
  const navigate = Route.useNavigate();
  const { data: request } = useSuspenseQuery(requestQuery(requestId));
  if (!request) return <RequestMissing />;
  return (
    <div className="space-y-5">
      <RecordHeader
        back={{ to: "/purchasing/requests", label: "All requests" }}
        title="New purchase order"
      />
      <OrderForm
        request={request}
        onSaved={(orderId) =>
          void navigate({ to: "/purchasing/orders/$orderId", params: { orderId } })
        }
      />
    </div>
  );
}
