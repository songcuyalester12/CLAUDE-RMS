import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { PosPage } from "@/features/pos/pos-page";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/point-of-sale")({
  head: () => moduleHead("point-of-sale"),
  component: PosPage,
  errorComponent: RouteError,
});
