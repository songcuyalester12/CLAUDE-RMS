import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { AppShell } from "@/components/layout/app-shell";
import { RouteError } from "@/components/shared/route-error";
import { accessQuery } from "@/features/access/access";
import { AccessProvider } from "@/features/access/access-context";
import { AccountBlocked } from "@/features/auth/account-blocked";
import { TemporaryPasswordPage } from "@/features/auth/temporary-password-page";
import { supabase } from "@/integrations/supabase/client";

// ssr: false because the session is kept in the browser, where the server cannot read it.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    const access = await context.queryClient.fetchQuery(accessQuery(data.user.id));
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
