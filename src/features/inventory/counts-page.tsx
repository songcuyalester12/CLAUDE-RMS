import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ClipboardList } from "lucide-react";
import { useId, useState } from "react";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAccess } from "@/features/access/access-context";
import { addDays, formatDay, manilaToday } from "@/lib/dates";
import { countsQuery, useInventoryAction } from "./inventory-service";
import { ReviewBadge } from "./review-badge";
import { useBranches } from "./use-branches";

export function CountsPage() {
  const { can } = useAccess();
  const { labelOf } = useBranches();
  const { data: counts } = useSuspenseQuery(countsQuery);

  return (
    <div className="max-w-5xl space-y-5">
      <PageIntro
        title="Stock counts"
        description="Count what is really there and compare it with the records."
      >
        {can("inventory.count") && (
          <FormDialog
            title="Start a stock count"
            trigger={
              <Button className="h-11">
                <ClipboardList aria-hidden="true" /> Start count
              </Button>
            }
          >
            {() => <StartCountForm />}
          </FormDialog>
        )}
      </PageIntro>

      {counts.length === 0 ? (
        <EmptyNote>No stock counts yet.</EmptyNote>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {counts.map((count) => (
            <li key={count.id}>
              <Link
                to="/inventory/counts/$countId"
                params={{ countId: count.id }}
                className="flex flex-col gap-2 p-4 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="min-w-0">
                  <span className="block font-medium">
                    {count.location}, {formatDay(count.countDate)}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {count.reference}. {labelOf(count.branchId)}. {count.countedBy}
                    {count.isBlind && ", blind count"}. {count.counted} of {count.items} items
                    counted
                  </span>
                </span>
                <ReviewBadge status={count.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StartCountForm() {
  const navigate = useNavigate();
  const { options: branches, locationsOf } = useBranches();
  const start = useInventoryAction("startCount");
  const [id] = useState(() => crypto.randomUUID());
  const [branchId, setBranchId] = useState(
    (branches.length === 1 ? branches[0]?.value : undefined) ?? "",
  );
  const [locationId, setLocationId] = useState("");
  const [date, setDate] = useState(() => manilaToday());
  const [isBlind, setIsBlind] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const blindId = useId();

  function submit() {
    setProblem(null);
    if (!branchId) return setProblem("Choose a branch.");
    if (!locationId) return setProblem("Choose a storage location.");
    start.mutate(
      { id, branchId, locationId, date, isBlind },
      {
        onSuccess: () =>
          void navigate({ to: "/inventory/counts/$countId", params: { countId: id } }),
        onError: (error) => setProblem(error.message),
      },
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {branches.length > 1 && (
        <SelectField
          label="Branch"
          value={branchId}
          options={branches}
          placeholder="Choose a branch"
          onChange={(next) => {
            setBranchId(next);
            setLocationId("");
          }}
        />
      )}
      <SelectField
        label="Storage location"
        value={locationId}
        options={locationsOf(branchId)}
        placeholder="Choose where to count"
        disabled={!branchId}
        onChange={setLocationId}
      />
      <FormField
        label="Count date"
        type="date"
        required
        min={addDays(manilaToday(), -1)}
        max={manilaToday()}
        value={date}
        onChange={(event) => setDate(event.target.value)}
      />
      <div className="flex items-start justify-between gap-4 rounded-md border p-3">
        <div>
          <Label htmlFor={blindId} className="text-base">
            Blind count
          </Label>
          <p className="text-sm text-muted-foreground">
            The person counting does not see the expected stock.
          </p>
        </div>
        <Switch id={blindId} checked={isBlind} onCheckedChange={setIsBlind} />
      </div>
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={start.isPending}>
        {start.isPending ? "Starting…" : "Start counting"}
      </Button>
    </form>
  );
}
