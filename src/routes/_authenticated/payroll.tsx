import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { PayrollPage } from "@/features/payroll/payroll-page";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/payroll")({
  head: () => moduleHead("payroll"),
  component: PayrollPage,
  errorComponent: RouteError,
});
