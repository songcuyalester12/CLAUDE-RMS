import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { WastagePage } from "@/features/wastage/wastage-page";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/wastage")({
  head: () => moduleHead("wastage"),
  component: WastagePage,
  errorComponent: RouteError,
});
