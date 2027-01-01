import { useRouterState } from "@tanstack/react-router";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { moduleForPath } from "@/config/modules";
import { roles } from "@/config/roles";
import { useAccess } from "@/features/access/access-context";
import { UserMenu } from "./user-menu";

export function AppHeader() {
  const { access, shownRole, previewRole } = useAccess();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const title = moduleForPath(pathname)?.title ?? "Page not found";

  return (
    <header className="sticky top-0 z-20 grid h-16 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b bg-card px-3 sm:px-6">
      <SidebarTrigger className="size-10 [&_svg]:size-5" aria-label="Show or hide the menu" />
      <p className="truncate font-semibold">{title}</p>
      <div className="flex items-center gap-2">
        {access.role === "owner" && (
          <>
            <span className="hidden text-sm text-muted-foreground sm:inline" id="view-as-label">
              View as
            </span>
            <Select
              value={shownRole}
              onValueChange={(value) => {
                const next = roles.find((item) => item.id === value);
                if (next) previewRole(next.id);
              }}
            >
              <SelectTrigger className="h-10 w-36 bg-card sm:w-[12.5rem]" aria-label="View as role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {roles.map((item) => (
                  <SelectItem key={item.id} value={item.id} className="py-2.5">
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        )}
        <UserMenu />
      </div>
    </header>
  );
}
