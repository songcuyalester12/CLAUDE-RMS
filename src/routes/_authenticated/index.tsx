import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";

import { useAccess } from "@/features/access/access-context";
import { DashboardPage } from "@/features/dashboard/dashboard-page";
import { dashboardQuery, getDashboardData } from "@/features/dashboard/dashboard-service";
import { EmptyNote } from "@/components/shared/page-intro";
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
  const source = useQuery({ ...dashboardQuery(search), placeholderData: keepPreviousData });
  const data = useMemo(
    () => source.data && getDashboardData(search, access.branches, source.data),
    [search, access.branches, source.data],
  );
  if (!data) return <EmptyNote>{source.error?.message ?? "Loading…"}</EmptyNote>;
  return (
    <DashboardPage
      data={data}
      onSearchChange={(next) => void navigate({ to: ".", search: next, resetScroll: false })}
    />
  );
}
