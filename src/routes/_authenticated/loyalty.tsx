import { createFileRoute } from "@tanstack/react-router";

import { LoyaltyPage } from "@/features/loyalty/loyalty-page";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/loyalty")({
  head: () => moduleHead("loyalty"),
  component: LoyaltyPage,
});
