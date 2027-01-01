import { useQuery } from "@tanstack/react-query";
import { Outlet } from "@tanstack/react-router";

import { SectionTabs } from "@/components/shared/section-tabs";
import { waitingPricesQuery } from "./menu-service";

export function MenuLayout() {
  const { data: waiting = 0 } = useQuery(waitingPricesQuery);
  return (
    <div className="space-y-6">
      <SectionTabs
        label="Menu pages"
        tabs={[
          { to: "/menu-management", label: "Menu items", exact: true },
          { to: "/menu-management/categories", label: "Categories" },
          { to: "/menu-management/prices", label: "Price changes", waiting },
        ]}
      />
      <Outlet />
    </div>
  );
}
