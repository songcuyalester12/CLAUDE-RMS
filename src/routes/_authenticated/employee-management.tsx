import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { EmployeesPage } from "@/features/employees/employees-page";
import { employeesQuery } from "@/features/employees/employees-service";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/employee-management")({
  loader: ({ context }) => context.queryClient.ensureQueryData(employeesQuery),
  head: () => moduleHead("employee-management"),
  component: EmployeesPage,
  errorComponent: RouteError,
  notFoundComponent: () => <p>This page was not found.</p>,
});
