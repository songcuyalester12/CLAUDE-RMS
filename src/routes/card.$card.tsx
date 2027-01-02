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
    // Lets the card be added to the home screen as an app, which iPhone alerts need.
    links: [
      { rel: "manifest", href: "/loyalty.webmanifest" },
      { rel: "apple-touch-icon", href: "/loyalty-192.png" },
    ],
  }),
  component: Page,
});

function Page() {
  return <CardPage card={Route.useParams().card} />;
}
