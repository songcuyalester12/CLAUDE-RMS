import { createFileRoute } from "@tanstack/react-router";

import { ExpensesPage } from "@/features/expenses/expenses-page";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/expenses")({
  head: () => moduleHead("expenses"),
  component: ExpensesPage,
});
