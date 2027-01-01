import { FilterSelect } from "@/components/shared/filter-select";
import { useBranches } from "./use-branches";

const ALL = "all";

interface BranchFiltersProps {
  branch: string | undefined;
  location: string | undefined;
  /** Changing the branch clears the location, which belongs to one branch only. */
  onChange: (next: { branch: string | undefined; location: string | undefined }) => void;
}

export function BranchFilters({ branch, location, onChange }: BranchFiltersProps) {
  const { options, locationsOf } = useBranches();
  const only = options.length === 1 ? options[0]?.value : undefined;
  const current = branch ?? only;
  return (
    <>
      {options.length > 1 && (
        <FilterSelect
          label="Branch"
          value={branch ?? ALL}
          onChange={(next) =>
            onChange({ branch: next === ALL ? undefined : next, location: undefined })
          }
          options={[{ value: ALL, label: "All branches" }, ...options]}
        />
      )}
      {current && (
        <FilterSelect
          label="Storage location"
          value={location ?? ALL}
          onChange={(next) =>
            onChange({ branch: current, location: next === ALL ? undefined : next })
          }
          options={[{ value: ALL, label: "All locations" }, ...locationsOf(current)]}
        />
      )}
    </>
  );
}
