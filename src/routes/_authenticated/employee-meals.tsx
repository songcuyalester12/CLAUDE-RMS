import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { EmployeeMealsPage } from "@/features/staff-meal/employee-meals-page";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/employee-meals")({
  head: () => moduleHead("employee-meals"),
  component: EmployeeMealsPage,
  errorComponent: RouteError,
});
