import { createFileRoute } from "@tanstack/react-router";

import { ModulePlaceholder } from "@/components/shared/module-placeholder";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/cash-reconciliation")({
  head: () => moduleHead("cash-reconciliation"),
  component: Page,
});

function Page() {
  return <ModulePlaceholder moduleId="cash-reconciliation" />;
}
