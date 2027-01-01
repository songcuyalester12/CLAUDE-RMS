import { createFileRoute } from "@tanstack/react-router";

import { ModulePlaceholder } from "@/components/shared/module-placeholder";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/reports")({
  head: () => moduleHead("reports"),
  component: Page,
});

function Page() {
  return <ModulePlaceholder moduleId="reports" />;
}
