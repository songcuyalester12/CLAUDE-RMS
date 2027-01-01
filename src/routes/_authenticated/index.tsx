import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";

import { useAccess } from "@/features/access/access-context";
import { DashboardPage } from "@/features/dashboard/dashboard-page";
import { getDashboardData } from "@/features/dashboard/dashboard-service";
import type { DashboardSearch } from "@/lib/date-range";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/")({
  validateSearch: (search: Record<string, unknown>): DashboardSearch => {
    const result: DashboardSearch = {};
    for (const key of ["branch", "range", "from", "to"] as const) {
      const value = search[key];
      if (typeof value === "string" && value) result[key] = value;
    }
    return result;
  },
  head: () => moduleHead("dashboard"),
  component: Dashboard,
});

function Dashboard() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { access } = useAccess();
  const data = useMemo(() => getDashboardData(search, access.branches), [search, access.branches]);
  return (
    <DashboardPage
      data={data}
      onSearchChange={(next) => void navigate({ to: ".", search: next, resetScroll: false })}
    />
  );
}
