import { createFileRoute } from "@tanstack/react-router";

import { CustomerOrderPage } from "@/features/customer/customer-order-page";

export const Route = createFileRoute("/order/$token")({
  // The customer's browser talks to the database itself; there is nothing to prepare on the server.
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { table?: string } =>
    search["table"] === undefined ? {} : { table: String(search["table"]).slice(0, 20) },
  head: () => ({ meta: [{ title: "Order" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

function Page() {
  const { token } = Route.useParams();
  const { table } = Route.useSearch();
  return <CustomerOrderPage token={token} table={table ?? ""} />;
}
