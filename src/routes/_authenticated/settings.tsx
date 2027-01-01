import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { kitchenRulesQuery } from "@/features/settings/kitchen-rules-service";
import { restaurantsQuery } from "@/features/settings/restaurants-service";
import { SettingsPage } from "@/features/settings/settings-page";
import { rulesQuery } from "@/features/suppliers/suppliers-service";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/settings")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(restaurantsQuery),
      context.queryClient.ensureQueryData(rulesQuery),
      context.queryClient.ensureQueryData(kitchenRulesQuery),
    ]),
  head: () => moduleHead("settings"),
  component: SettingsPage,
  errorComponent: RouteError,
  notFoundComponent: () => <p>This page was not found.</p>,
});
