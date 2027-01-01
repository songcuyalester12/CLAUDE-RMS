import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { PurchaseApprovalsPage } from "@/features/purchasing/approvals-page";
import { approvalsQuery } from "@/features/purchasing/purchasing-service";
import { subpageHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/purchasing/approvals")({
  loader: ({ context }) => context.queryClient.ensureQueryData(approvalsQuery),
  head: () =>
    subpageHead(
      "Purchase approvals",
      "Requests, orders, deliveries and payments waiting for a decision.",
    ),
  component: PurchaseApprovalsPage,
  errorComponent: RouteError,
});
