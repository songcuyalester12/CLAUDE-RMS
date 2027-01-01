import { useSuspenseQuery } from "@tanstack/react-query";

import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { locationsQuery } from "./inventory-service";

/** The branches this person works in, with labels, and the storage locations inside each. */
export function useBranches() {
  const { access } = useAccess();
  const { data: locations } = useSuspenseQuery(locationsQuery);
  const active = access.branches.filter((branch) => branch.isActive);

  return {
    branches: active,
    options: active.map((branch) => ({
      value: branch.id,
      label: branchLabel(branch, access.branches),
    })),
    labelOf: (id: string) => {
      const branch = access.branches.find((item) => item.id === id);
      return branch ? branchLabel(branch, access.branches) : "";
    },
    restaurantOf: (id: string) =>
      access.branches.find((branch) => branch.id === id)?.restaurantId ?? null,
    locationsOf: (branchId: string) =>
      locations
        .filter((location) => location.branch_id === branchId && location.is_active)
        .map((location) => ({ value: location.id, label: location.name })),
  };
}
