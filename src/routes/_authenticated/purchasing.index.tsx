import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { OverviewPage } from "@/features/purchasing/overview-page";
import { overviewQuery } from "@/features/purchasing/purchasing-service";
import { idParams } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/purchasing/")({
  validateSearch: (search: Record<string, unknown>): { branch?: string } =>
    idParams(search, ["branch"]),
  loaderDeps: ({ search }) => ({ branch: search.branch }),
  loader: ({ context, deps }) =>
    context.queryClient.ensureQueryData(overviewQuery(deps.branch ?? null)),
  component: Page,
  errorComponent: RouteError,
});

function Page() {
  const { branch } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <OverviewPage
      branch={branch}
      onBranchChange={(next) =>
        void navigate({ to: ".", search: next ? { branch: next } : {}, resetScroll: false })
      }
    />
  );
}
