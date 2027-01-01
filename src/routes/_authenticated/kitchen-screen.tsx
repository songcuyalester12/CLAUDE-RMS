import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { KitchenPage } from "@/features/kitchen/kitchen-page";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/kitchen-screen")({
  head: () => moduleHead("kitchen-screen"),
  component: KitchenPage,
  errorComponent: RouteError,
});
