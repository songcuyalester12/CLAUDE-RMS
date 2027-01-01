import { createFileRoute } from "@tanstack/react-router";

import { AuditPage } from "@/features/audit/audit-page";
import type { AuditSearch } from "@/features/audit/audit-service";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/audit-logs")({
  validateSearch: (search: Record<string, unknown>): AuditSearch => {
    const result: AuditSearch = {};
    for (const key of ["branch", "entity"] as const) {
      const value = search[key];
      // A branch id is a UUID; anything else would make the database reject the request.
      if (typeof value !== "string" || (key === "branch" && !/^[0-9a-f-]{36}$/i.test(value))) {
        continue;
      }
      result[key] = value;
    }
    return result;
  },
  head: () => moduleHead("audit-logs"),
  component: Page,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <AuditPage
      search={search}
      onSearchChange={(next) => void navigate({ to: ".", search: next, resetScroll: false })}
    />
  );
}
