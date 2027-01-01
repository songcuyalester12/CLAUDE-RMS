import { Link, useRouterState } from "@tanstack/react-router";

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { business } from "@/config/business";
import { moduleForPath, modules } from "@/config/modules";
import { canOpen } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { BrandMark } from "./brand-mark";

export function AppSidebar() {
  const { access, shownRole } = useAccess();
  const { setOpenMobile } = useSidebar();
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  const currentId = moduleForPath(pathname)?.id;

  const visible = modules.filter((module) => canOpen(access, module.id, shownRole));
  const groups = [...new Set(visible.map((module) => module.group))];

  return (
    <Sidebar collapsible="icon" className="border-sidebar-border">
      <SidebarHeader className="h-16 justify-center border-b border-sidebar-border">
        <div className="flex items-center gap-3 px-1 group-data-[collapsible=icon]:px-0">
          <BrandMark className="size-8 shrink-0" />
          <div className="min-w-0 group-data-[collapsible=icon]:hidden">
            <p className="text-base leading-tight font-semibold text-sidebar-accent-foreground">
              {business.shortName}
            </p>
            <p className="text-xs leading-tight text-sidebar-foreground">
              Restaurant Management System
            </p>
          </div>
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
                            className="h-10 gap-3 px-3 data-[active=true]:bg-sidebar-primary data-[active=true]:font-semibold data-[active=true]:text-sidebar-primary-foreground md:h-9"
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
    </Sidebar>
  );
}
