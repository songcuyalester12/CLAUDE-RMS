import { Outlet } from "@tanstack/react-router";

import { SectionTabs } from "@/components/shared/section-tabs";

export function SuppliersLayout() {
  return (
    <div className="space-y-6">
      <SectionTabs
        label="Supplier pages"
        tabs={[
          { to: "/suppliers", label: "Suppliers", exact: true },
          { to: "/suppliers/prices", label: "Prices" },
          { to: "/suppliers/bills", label: "Bills" },
          { to: "/suppliers/payments", label: "Payments" },
        ]}
      />
      <Outlet />
    </div>
  );
}
