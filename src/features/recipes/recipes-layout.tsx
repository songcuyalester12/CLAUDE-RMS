import { useQuery } from "@tanstack/react-query";
import { Outlet } from "@tanstack/react-router";

import { SectionTabs } from "@/components/shared/section-tabs";
import { useAccess } from "@/features/access/access-context";
import { waitingRecipesQuery } from "./recipes-service";

export function RecipesLayout() {
  const { can } = useAccess();
  const { data: waiting = 0 } = useQuery(waitingRecipesQuery);
  return (
    <div className="space-y-6">
      <SectionTabs
        label="Recipe pages"
        tabs={[
          { to: "/recipe-management", label: "Recipes", exact: true },
          { to: "/recipe-management/batches", label: "Batches" },
          { to: "/recipe-management/portions", label: "Portion checks" },
          ...(can("recipes.manage")
            ? [{ to: "/recipe-management/approvals", label: "Approvals", waiting } as const]
            : []),
        ]}
      />
      <Outlet />
    </div>
  );
}
