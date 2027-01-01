import { createFileRoute } from "@tanstack/react-router";

import { LocationsPage } from "@/features/inventory/locations-page";
import { subpageHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/inventory/locations")({
  head: () => subpageHead("Storage locations", "Where each branch keeps its stock."),
  component: LocationsPage,
});
