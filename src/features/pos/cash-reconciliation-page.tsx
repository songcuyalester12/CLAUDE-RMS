/** The side-menu home of the daily cash check. Cashiers count their own drawer in their shift. */
import { useState } from "react";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { SelectField } from "@/components/shared/select-field";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { DayCheckPanel } from "./day-check";

export function CashReconciliationPage() {
  const { access, can } = useAccess();
  const branches = access.branches.filter((branch) => branch.isActive);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");

  if (!branchId) return <EmptyNote>You are not assigned to an active branch.</EmptyNote>;

  return (
    <div className="space-y-4">
      <PageIntro
        title="Cash Reconciliation"
        description="Compare the money you counted with the recorded sales."
      />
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
      {can("pos.manage") ? (
        <DayCheckPanel key={branchId} branchId={branchId} />
      ) : (
        <EmptyNote>
          Only the manager or owner can do the daily cash check. To count your drawer, open Point of
          Sale, then Shift.
        </EmptyNote>
      )}
    </div>
  );
}
