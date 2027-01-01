import { createFileRoute } from "@tanstack/react-router";

import { ModulePlaceholder } from "@/components/shared/module-placeholder";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/point-of-sale")({
  head: () => moduleHead("point-of-sale"),
  component: Page,
});

function Page() {
  return <ModulePlaceholder moduleId="point-of-sale" />;
}
