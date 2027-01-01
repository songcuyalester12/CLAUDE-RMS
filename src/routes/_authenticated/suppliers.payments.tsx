import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { PaymentsPage } from "@/features/suppliers/payments-page";
import { paymentsQuery } from "@/features/suppliers/suppliers-service";
import { subpageHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/suppliers/payments")({
  loader: ({ context }) => context.queryClient.ensureQueryData(paymentsQuery),
  head: () =>
    subpageHead("Supplier payments", "Payments prepared, approved and paid to suppliers."),
  component: PaymentsPage,
  errorComponent: RouteError,
});
