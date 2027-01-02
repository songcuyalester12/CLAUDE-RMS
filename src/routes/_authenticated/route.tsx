import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { AppShell } from "@/components/layout/app-shell";
import { RouteError } from "@/components/shared/route-error";
import { accessQuery, type Access } from "@/features/access/access";
import { AccessProvider } from "@/features/access/access-context";
import { AccountBlocked } from "@/features/auth/account-blocked";
import { TemporaryPasswordPage } from "@/features/auth/temporary-password-page";
import { supabase } from "@/integrations/supabase/client";
import { savedAccess, savedUserId } from "@/lib/offline-cache";

// ssr: false because the session is kept in the browser, where the server cannot read it.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  head: () => ({
    links: [
      { rel: "manifest", href: "/pos.webmanifest" },
      { rel: "apple-touch-icon", href: "/pos-192.png" },
    ],
  }),
  beforeLoad: async ({ context }) => {
    // With a dead connection the login check retries for half a minute. When this device has a
    // saved copy, six seconds is long enough to wait.
    const known = savedUserId();
    const answer = await Promise.race([
      supabase.auth.getUser(),
      new Promise<null>((done) => (known ? setTimeout(() => done(null), 6000) : undefined)),
    ]);
    // Without internet the login cannot be checked, so the copy on this device opens the app.
    // The database still checks every save once there is internet again.
    const offline = !answer || answer.error?.name === "AuthRetryableFetchError";
    const userId = answer?.data.user?.id ?? (offline ? known : null);
    if (!userId || (answer?.error && !offline)) throw redirect({ to: "/auth" });
    const saved = savedAccess(userId) as Access | null;
    if (offline && saved) return { access: saved };
    const access = await context.queryClient.fetchQuery(accessQuery(userId));
    return { access };
  },
  component: Layout,
  errorComponent: RouteError,
  pendingComponent: () => <p className="p-8 text-center text-muted-foreground">Loading…</p>,
});

function Layout() {
  const { access } = Route.useRouteContext();
  if (!access || !access.isActive) return <AccountBlocked reason="inactive" />;
  if (access.mustChangePassword) return <TemporaryPasswordPage access={access} />;
  if (access.branches.length === 0 && access.role !== "owner") {
    return <AccountBlocked reason="no-branch" />;
  }
  return (
    <AccessProvider access={access}>
      <AppShell>
        <Outlet />
      </AppShell>
    </AccessProvider>
  );
}
