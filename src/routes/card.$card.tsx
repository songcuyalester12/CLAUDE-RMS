import { createFileRoute } from "@tanstack/react-router";

import { CardPage } from "@/features/loyalty/card-page";

export const Route = createFileRoute("/card/$card")({
  ssr: false,
  // The address is the key to the card, so it is never passed on to another website.
  head: () => ({
    meta: [
      { title: "Loyalty card" },
      { name: "robots", content: "noindex" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: Page,
});

function Page() {
  return <CardPage card={Route.useParams().card} />;
}
