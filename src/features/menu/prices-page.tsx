import { useSuspenseQuery } from "@tanstack/react-query";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { pricesQuery } from "./menu-service";
import { PriceList } from "./price-list";

export function PricesPage() {
  const { data: requests } = useSuspenseQuery(pricesQuery(null));
  const waiting = requests.filter((request) => request.status === "pending");
  const decided = requests.filter((request) => request.status !== "pending");
  return (
    <div className="max-w-5xl space-y-8">
      <PageIntro
        title="Price changes"
        description="A new price becomes active only after someone else approves it. The owner's changes apply at once."
      />
      <section aria-labelledby="waiting" className="space-y-3">
        <h2 id="waiting" className="text-lg font-semibold">
          Waiting for approval
        </h2>
        {waiting.length === 0 ? (
          <EmptyNote>No price change is waiting.</EmptyNote>
        ) : (
          <PriceList requests={waiting} showItem />
        )}
      </section>
      {decided.length > 0 && (
        <section aria-labelledby="decided" className="space-y-3">
          <h2 id="decided" className="text-lg font-semibold">
            Recent changes
          </h2>
          <PriceList requests={decided} showItem />
        </section>
      )}
    </div>
  );
}
