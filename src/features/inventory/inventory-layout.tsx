import { useQuery } from "@tanstack/react-query";
import { Outlet } from "@tanstack/react-router";

import { SectionTabs } from "@/components/shared/section-tabs";
import { useAccess } from "@/features/access/access-context";
import { pendingReviewsQuery } from "./inventory-service";

export function InventoryLayout() {
  const { can } = useAccess();
  const { data: waiting = 0 } = useQuery(pendingReviewsQuery);
  const canApprove = can("inventory.approve");

  return (
    <div className="space-y-6">
      <SectionTabs
        label="Inventory pages"
        tabs={[
          { to: "/inventory", label: "Stock", exact: true },
          { to: "/inventory/ingredients", label: "Ingredients" },
          { to: "/inventory/movements", label: "Movements" },
          { to: "/inventory/counts", label: "Counts" },
          canApprove
            ? { to: "/inventory/approvals", label: "Approvals", waiting }
            : { to: "/inventory/approvals", label: "Requests" },
          { to: "/inventory/locations", label: "Storage" },
        ]}
      />
      <Outlet />
    </div>
  );
}
