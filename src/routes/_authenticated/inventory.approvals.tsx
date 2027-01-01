import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { ApprovalsPage } from "@/features/inventory/approvals-page";
import { requestsQuery } from "@/features/inventory/inventory-service";
import { subpageHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/inventory/approvals")({
  loader: ({ context }) => context.queryClient.ensureQueryData(requestsQuery),
  head: () => subpageHead("Stock approvals", "Stock changes and counts waiting for a decision."),
  component: ApprovalsPage,
  errorComponent: RouteError,
  notFoundComponent: () => <p>This page was not found.</p>,
});
