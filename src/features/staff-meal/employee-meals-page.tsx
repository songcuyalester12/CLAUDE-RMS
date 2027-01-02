/** The side-menu home of staff meals: record one, see today's, and for managers the costs. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { SelectField } from "@/components/shared/select-field";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { formatDateTime } from "@/lib/dates";
import { StaffMealButton } from "./staff-meal-button";
import { StaffMealPanel } from "./staff-meal-panel";
import { optionsQuery } from "./staff-meal-service";

export function EmployeeMealsPage() {
  const { access, can } = useAccess();
  const branches = access.branches.filter((branch) => branch.isActive);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const canRecord = can("staff_meal.record");

  if (!branchId) return <EmptyNote>You are not assigned to an active branch.</EmptyNote>;

  return (
    <div className="space-y-4">
      <PageIntro title="Employee Meals" description="Food for the staff. It is not a sale.">
        {canRecord && <StaffMealButton branchId={branchId} />}
      </PageIntro>
      {branches.length > 1 && (
        <div className="max-w-xs">
          <SelectField
            label="Branch"
            value={branchId}
            options={branches.map((branch) => ({
              value: branch.id,
              label: branchLabel(branch, access.branches),
            }))}
            onChange={setBranchId}
          />
        </div>
      )}
      {canRecord && <TodaysMeals key={branchId} branchId={branchId} />}
      {can("pos.manage") && <StaffMealPanel key={`cost ${branchId}`} branchId={branchId} />}
    </div>
  );
}

function TodaysMeals({ branchId }: { branchId: string }) {
  const options = useQuery(optionsQuery(branchId));
  const today = options.data?.today;
  return (
    <Panel title="Saved today">
      {options.data?.overLimit && (
        <p className="mb-2 font-medium text-warning">
          Today's staff meals are over the daily limit.
        </p>
      )}
      {!today ? (
        <p className="text-muted-foreground">{options.error?.message ?? "Loading…"}</p>
      ) : today.length === 0 ? (
        <p className="text-muted-foreground">No staff meals yet today.</p>
      ) : (
        <ul className="divide-y">
          {today.map((entry) => (
            <li key={entry.id} className="py-2">
              <span className="font-medium">
                {entry.kind === "money" ? "Money only" : entry.items.join(", ")}
              </span>
              <span className="block text-sm text-muted-foreground">
                By {entry.by}, {formatDateTime(entry.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
