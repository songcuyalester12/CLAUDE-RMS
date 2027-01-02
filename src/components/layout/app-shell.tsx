import { Link, Navigate, useRouterState } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { SidebarProvider } from "@/components/ui/sidebar";
import { moduleForPath, modules } from "@/config/modules";
import { roleName } from "@/config/roles";
import { canOpen } from "@/features/access/access";
import { OfflineSales } from "@/features/pos/offline-sales";
import { useAccess } from "@/features/access/access-context";
import { keepAppOnDevice } from "@/lib/keep-app";
import { cn } from "@/lib/utils";
import { useOnline } from "@/lib/online";
import { AppHeader } from "./app-header";
import { AppSidebar } from "./app-sidebar";

export function AppShell({ children }: { children: ReactNode }) {
  const online = useOnline();
  useEffect(() => keepAppOnDevice(), []);
  // The cashier and kitchen screens take the whole tablet: no title bar, and the menu stays closed.
  const path = useRouterState({ select: (state) => state.location.pathname });
  const selling = path === "/point-of-sale" || path === "/kitchen-screen";
  return (
    <SidebarProvider>
      <AppSidebar hidden={selling} />
      <div className={cn("flex min-w-0 flex-1 flex-col", selling && "lg:h-dvh")}>
        <div className={cn(selling && "lg:hidden")}>
          <AppHeader />
        </div>
        <main
          className={cn(
            "mx-auto w-full flex-1",
            selling ? "p-2 lg:flex lg:min-h-0 lg:flex-col lg:p-0" : "max-w-[90rem] p-4 sm:p-6",
          )}
        >
          {!online && (
            <p
              role="status"
              className="mb-4 rounded-lg border border-pos-action bg-accent px-4 py-3 font-semibold"
            >
              No internet. You can still take new cash and GCash sales in Point of Sale. Kitchen
              Screen and other pages need internet.
            </p>
          )}
          <OfflineSales />
          <RoleGate>{children}</RoleGate>
        </main>
      </div>
    </SidebarProvider>
  );
}

function RoleGate({ children }: { children: ReactNode }) {
  const { access, shownRole } = useAccess();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const current = moduleForPath(pathname);
  if (!current || canOpen(access, current.id, shownRole)) return children;

  const previewing = shownRole !== access.role;
  const firstPage = modules.find((module) => canOpen(access, module.id, shownRole));
  // Staff without the dashboard start on the first page they do have.
  if (!previewing && current.to === "/" && firstPage) return <Navigate to={firstPage.to} replace />;

  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-2xl font-semibold">{current.title} is not available</h1>
      <p className="mt-3 text-muted-foreground">
        {previewing
          ? `The ${roleName(shownRole)} role cannot open this page. Change “View as” to go back, or open a page this role uses.`
          : "Your role cannot open this page. Ask the owner if you need it."}
      </p>
      {firstPage && (
        <Button asChild className="mt-6 h-11 px-5">
          <Link to={firstPage.to}>Open {firstPage.title}</Link>
        </Button>
      )}
    </div>
  );
}
