import { DateRangeFilter } from "@/components/shared/date-range-filter";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ALL_BRANCHES } from "@/config/business";
import { DEFAULT_RANGE, type DashboardSearch } from "@/lib/date-range";
import type { DashboardData } from "../types";

interface DashboardFiltersProps {
  data: DashboardData;
  onSearchChange: (search: DashboardSearch) => void;
}

export function DashboardFilters({ data, onSearchChange }: DashboardFiltersProps) {
  const { branchId, range, today, earliestDay } = data;

  function update(next: { branch?: string; range?: string; from?: string; to?: string }) {
    const branch = next.branch ?? branchId;
    const preset = next.range ?? range.preset;
    onSearchChange({
      ...(branch !== ALL_BRANCHES && { branch }),
      ...(preset !== DEFAULT_RANGE && { range: preset }),
      ...(preset === "custom" && { from: next.from ?? range.from, to: next.to ?? range.to }),
    });
  }

  return (
    <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Branch</p>
        <Select value={branchId} onValueChange={(branch) => update({ branch })}>
          <SelectTrigger className="h-11 bg-card sm:w-60" aria-label="Branch">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_BRANCHES} className="py-2.5">
              All branches
            </SelectItem>
            {data.branches.map((branch) => (
              <SelectItem key={branch.id} value={branch.id} className="py-2.5">
                {branch.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <DateRangeFilter
        range={range}
        today={today}
        earliestDay={earliestDay}
        onChange={update}
      />
    </div>
  );
}
