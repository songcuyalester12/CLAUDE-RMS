import { Link, useRouterState } from "@tanstack/react-router";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { moduleForPath, modules } from "@/config/modules";
import { canOpen } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { BrandMark } from "./brand-mark";

export function AppSidebar({ hidden = false }: { hidden?: boolean }) {
  const { access, shownRole } = useAccess();
  const { setOpenMobile } = useSidebar();
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  const currentId = moduleForPath(pathname)?.id;

  const visible = modules.filter((module) => canOpen(access, module.id, shownRole));
  const groups = [...new Set(visible.map((module) => module.group))];

  return (
    <Sidebar collapsible={hidden ? "offcanvas" : "icon"} className="border-sidebar-border">
      <SidebarHeader className="items-center border-b border-sidebar-border py-3">
        <BrandMark className="size-16 group-data-[collapsible=icon]:size-8" />
        <div className="text-center leading-none group-data-[collapsible=icon]:hidden">
          <p className="text-2xl font-extrabold">
            <span className="text-brand">Ka</span>
            <span className="text-pos-action">Hapsay</span>
          </p>
          <p className="mt-1 text-[0.7rem] font-semibold tracking-[0.25em] text-brand">
            POS SYSTEM
          </p>
        </div>
      </SidebarHeader>

      <SidebarContent className="gap-0 py-2 [scrollbar-color:var(--sidebar-accent)_transparent] [scrollbar-width:thin] group-data-[collapsible=icon]:overflow-auto">
        <nav aria-label="Main menu">
          {groups.map((group) => (
            <SidebarGroup key={group} className="py-1">
              <SidebarGroupLabel>{group}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {visible
                    .filter((module) => module.group === group)
                    .map((module) => {
                      const active = module.id === currentId;
                      return (
                        <SidebarMenuItem key={module.id}>
                          <SidebarMenuButton
                            asChild
                            isActive={active}
                            tooltip={module.title}
                            className="h-10 gap-3 px-3 data-[active=true]:bg-sidebar-primary data-[active=true]:font-semibold data-[active=true]:text-sidebar-primary-foreground data-[active=true]:hover:bg-sidebar-primary data-[active=true]:hover:text-sidebar-primary-foreground md:h-9"
                          >
                            <Link
                              to={module.to}
                              aria-current={active ? "page" : undefined}
                              onClick={() => setOpenMobile(false)}
                            >
                              <module.icon aria-hidden="true" />
                              <span>{module.title}</span>
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </nav>
      </SidebarContent>

      {canOpen(access, "point-of-sale", shownRole) && (
        <SidebarFooter className="border-t border-sidebar-border group-data-[collapsible=icon]:hidden">
          <p className="truncate px-1 text-sm font-semibold">{access.fullName}</p>
          <Button asChild className="h-11 w-full">
            <Link to="/point-of-sale" onClick={() => setOpenMobile(false)}>
              New Sale
            </Link>
          </Button>
        </SidebarFooter>
      )}
    </Sidebar>
  );
}
