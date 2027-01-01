import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { PricesPage } from "@/features/suppliers/prices-page";
import { pricesQuery } from "@/features/suppliers/suppliers-service";
import { subpageHead } from "@/lib/page-head";
import { textParams } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/suppliers/prices")({
  validateSearch: (search: Record<string, unknown>): { q?: string } => textParams(search, ["q"]),
  loader: ({ context }) => context.queryClient.ensureQueryData(pricesQuery),
  head: () => subpageHead("Supplier prices", "Compare what each supplier really charges."),
  component: Page,
  errorComponent: RouteError,
});

function Page() {
  const { q } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <PricesPage
      text={q}
      onTextChange={(next) =>
        void navigate({
          to: ".",
          search: next ? { q: next } : {},
          replace: true,
          resetScroll: false,
        })
      }
    />
  );
}
