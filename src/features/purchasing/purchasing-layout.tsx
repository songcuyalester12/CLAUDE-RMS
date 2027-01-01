import { useQuery } from "@tanstack/react-query";
import { Outlet } from "@tanstack/react-router";

import { SectionTabs } from "@/components/shared/section-tabs";
import { pendingApprovalsQuery } from "./purchasing-service";

export function PurchasingLayout() {
  const { data: waiting = 0 } = useQuery(pendingApprovalsQuery);
  return (
    <div className="space-y-6">
      <SectionTabs
        label="Purchasing pages"
        tabs={[
          { to: "/purchasing", label: "Overview", exact: true },
          { to: "/purchasing/requests", label: "Requests" },
          { to: "/purchasing/orders", label: "Orders" },
          { to: "/purchasing/approvals", label: "Approvals", waiting },
        ]}
      />
      <Outlet />
    </div>
  );
}
