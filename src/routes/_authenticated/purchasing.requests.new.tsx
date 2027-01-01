import { createFileRoute } from "@tanstack/react-router";

import { RecordHeader } from "@/components/shared/record-page";
import { RouteError } from "@/components/shared/route-error";
import { RequestForm } from "@/features/purchasing/request-form";
import { subpageHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/purchasing/requests/new")({
  head: () => subpageHead("New purchase request", "Ask for ingredients before buying them."),
  component: Page,
  errorComponent: RouteError,
});

function Page() {
  return (
    <div className="space-y-5">
      <RecordHeader
        back={{ to: "/purchasing/requests", label: "All requests" }}
        title="New purchase request"
      />
      <RequestForm />
    </div>
  );
}
