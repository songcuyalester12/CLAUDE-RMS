import { createFileRoute } from "@tanstack/react-router";

import { ModulePlaceholder } from "@/components/shared/module-placeholder";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/stock-transfers")({
  head: () => moduleHead("stock-transfers"),
  component: Page,
});

function Page() {
  return <ModulePlaceholder moduleId="stock-transfers" />;
}
