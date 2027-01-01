import { Outlet } from "@tanstack/react-router";

import { SectionTabs } from "@/components/shared/section-tabs";

export function CostingLayout() {
  return (
    <div className="space-y-6">
      <SectionTabs
        label="Food costing pages"
        tabs={[
          { to: "/food-costing", label: "Overview", exact: true },
          { to: "/food-costing/items", label: "Item costs" },
        ]}
      />
      <Outlet />
    </div>
  );
}
