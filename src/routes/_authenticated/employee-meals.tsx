import { createFileRoute } from "@tanstack/react-router";

import { ModulePlaceholder } from "@/components/shared/module-placeholder";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/employee-meals")({
  head: () => moduleHead("employee-meals"),
  component: Page,
});

function Page() {
  return <ModulePlaceholder moduleId="employee-meals" />;
}
