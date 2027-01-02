import { createFileRoute } from "@tanstack/react-router";

import { JoinPage } from "@/features/loyalty/join-page";

export const Route = createFileRoute("/join/$token")({
  ssr: false,
  head: () => ({ meta: [{ title: "Loyalty card" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

function Page() {
  return <JoinPage token={Route.useParams().token} />;
}
