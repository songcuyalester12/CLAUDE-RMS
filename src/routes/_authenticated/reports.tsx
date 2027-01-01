import { createFileRoute } from "@tanstack/react-router";

import { ReportsPage } from "@/features/reports/reports-page";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/reports")({
  head: () => moduleHead("reports"),
  component: ReportsPage,
});
