import { useRouterState } from "@tanstack/react-router";

import { SidebarTrigger } from "@/components/ui/sidebar";
import { moduleForPath } from "@/config/modules";
import { UserMenu } from "./user-menu";
import { ViewAs } from "./view-as";

export function AppHeader() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const title = moduleForPath(pathname)?.title ?? "Page not found";

  return (
    <header className="sticky top-0 z-20 grid h-16 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b bg-card px-3 sm:px-6">
      <SidebarTrigger className="size-10 [&_svg]:size-5" aria-label="Show or hide the menu" />
      <p className="truncate font-semibold">{title}</p>
      <div className="flex items-center gap-2">
        <ViewAs />
        <UserMenu />
      </div>
    </header>
  );
}
