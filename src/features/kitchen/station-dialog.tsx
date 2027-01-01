import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { setStation, stationsQuery, type CategoryStation } from "./kitchen-service";

const options: { value: CategoryStation; label: string }[] = [
  { value: "food", label: "Food (kitchen)" },
  { value: "drinks", label: "Drinks" },
  { value: "none", label: "Not shown here" },
];

/** Which menu categories the kitchen makes, which are drinks, and which need no making. */
export function StationDialog({ branchId }: { branchId: string }) {
  return (
    <FormDialog
      title="Food and drinks"
      description="Choose where each menu category is made."
      trigger={
        <Button variant="outline" className="h-11 bg-card">
          Categories
        </Button>
      }
    >
      {() => <Stations branchId={branchId} />}
    </FormDialog>
  );
}

function Stations({ branchId }: { branchId: string }) {
  const list = useQuery(stationsQuery(branchId));
  const save = useRecordAction(setStation);
  if (!list.data) return <p>{list.error?.message ?? "Loading…"}</p>;
  return (
    <div className="space-y-3">
      {list.data.map((category) => (
        <SelectField
          key={category.id}
          label={category.name}
          value={category.station}
          options={options}
          onChange={(value) =>
            void save
              .mutateAsync({ categoryId: category.id, station: value as CategoryStation })
              .catch((error: Error) => toast.error(error.message))
          }
        />
      ))}
    </div>
  );
}
