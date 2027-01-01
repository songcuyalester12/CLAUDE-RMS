import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { CountsPage } from "@/features/inventory/counts-page";
import { countsQuery } from "@/features/inventory/inventory-service";
import { subpageHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/inventory/counts/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(countsQuery),
  head: () => subpageHead("Stock counts", "Count real stock and compare it with the records."),
  component: CountsPage,
  errorComponent: RouteError,
  notFoundComponent: () => <p>This page was not found.</p>,
});
