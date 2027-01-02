import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { CashReconciliationPage } from "@/features/pos/cash-reconciliation-page";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/cash-reconciliation")({
  head: () => moduleHead("cash-reconciliation"),
  component: CashReconciliationPage,
  errorComponent: RouteError,
});
