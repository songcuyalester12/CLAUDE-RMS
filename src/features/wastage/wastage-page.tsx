/** The side-menu home of wastage: record it, see today's, and for managers what it cost. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { DocumentPreview } from "@/components/shared/document-field";
import { FormField } from "@/components/shared/form-field";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { useRecordAction } from "@/lib/database";
import { formatDateTime, manilaToday } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { WastageButton } from "./wastage-button";
import { cancelWastage, optionsQuery, reasonName, reportQuery } from "./wastage-service";

export function WastagePage() {
  const { access, can } = useAccess();
  const branches = access.branches.filter((branch) => branch.isActive);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const canRecord = can("wastage.record");

  if (!branchId) return <EmptyNote>You are not assigned to an active branch.</EmptyNote>;

  return (
    <div className="space-y-4">
      <PageIntro title="Wastage" description="Spoiled, burnt and returned food.">
        {canRecord && <WastageButton branchId={branchId} />}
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
      {canRecord && <Today key={branchId} branchId={branchId} />}
      {can("pos.manage") && <Costs key={`cost ${branchId}`} branchId={branchId} />}
    </div>
  );
}

function Today({ branchId }: { branchId: string }) {
  const options = useQuery(optionsQuery(branchId));
  const today = options.data?.today;
  return (
    <Panel title="Saved today">
      {!today ? (
        <p className="text-muted-foreground">{options.error?.message ?? "Loading…"}</p>
      ) : today.length === 0 ? (
        <p className="text-muted-foreground">No wastage yet today.</p>
      ) : (
        <ul className="divide-y">
          {today.map((entry) => (
            <li key={entry.id} className="py-2">
              <span className="font-medium">{entry.items.join(", ")}</span>
              <span className="block text-sm text-muted-foreground">
                {reasonName(entry.reason)}
                {entry.note && `: ${entry.note}`}. By {entry.by}, {formatDateTime(entry.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Costs({ branchId }: { branchId: string }) {
  const [date, setDate] = useState(() => manilaToday());
  const report = useQuery({ ...reportQuery(branchId, date), enabled: date !== "" });
  const cancel = useRecordAction(cancelWastage);
  const [asking, setAsking] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const data = report.data;

  const totals = (title: string, rows: { name: string; cost: number }[]) =>
    rows.length > 0 && (
      <div className="mt-4">
        <h3 className="font-semibold">{title}</h3>
        <dl className="divide-y">
          {rows.map((row) => (
            <div key={row.name} className="flex justify-between gap-3 py-1">
              <dt>{row.name}</dt>
              <dd className="tabular-nums">{pesoExact(row.cost)}</dd>
            </div>
          ))}
        </dl>
      </div>
    );

  return (
    <Panel title="What it cost">
      <div className="max-w-xs">
        <FormField
          label="Day"
          type="date"
          max={manilaToday()}
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </div>
      {!data ? (
        <p className="mt-3 text-muted-foreground">{report.error?.message ?? "Loading…"}</p>
      ) : (
        <>
          <dl className="mt-3 grid grid-cols-2 gap-y-1 tabular-nums">
            <dt>That day</dt>
            <dd className="text-right font-semibold">{pesoExact(data.day)}</dd>
            <dt>That month</dt>
            <dd className="text-right font-semibold">{pesoExact(data.total)}</dd>
          </dl>
          {totals(
            "By reason, this month",
            data.byReason.map((row) => ({ name: reasonName(row.reason), cost: row.cost })),
          )}
          {totals("Most wasted, this month", data.top)}
          {data.entries.length === 0 ? (
            <p className="mt-3 text-muted-foreground">No wastage in this month.</p>
          ) : (
            <ul className="mt-4 divide-y">
              {data.entries.map((entry) => (
                <li key={entry.id} className="py-2">
                  <div className="flex justify-between gap-3">
                    <span className="font-medium">{entry.items.join(", ")}</span>
                    <span className={entry.cancelled ? "line-through" : "font-medium"}>
                      {pesoExact(entry.cost)}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {reasonName(entry.reason)}
                    {entry.note && `: ${entry.note}`}. By {entry.by}, {formatDateTime(entry.at)}
                    {entry.cancelled && ". Cancelled."}
                  </p>
                  {entry.photoPath &&
                    (shown === entry.id ? (
                      <DocumentPreview path={entry.photoPath} label="photo" />
                    ) : (
                      <Button
                        variant="link"
                        className="mr-4 h-11 px-0"
                        onClick={() => setShown(entry.id)}
                      >
                        See photo
                      </Button>
                    ))}
                  {!entry.cancelled &&
                    (asking === entry.id ? (
                      <div className="flex gap-2">
                        <Button
                          variant="destructive"
                          className="h-11"
                          disabled={cancel.isPending}
                          onClick={() =>
                            void cancel
                              .mutateAsync(entry.id)
                              .catch((error: Error) => toast.error(error.message))
                          }
                        >
                          Yes, cancel it
                        </Button>
                        <Button variant="outline" className="h-11" onClick={() => setAsking(null)}>
                          Keep it
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="link"
                        className="h-11 px-0"
                        onClick={() => setAsking(entry.id)}
                      >
                        Cancel this entry
                      </Button>
                    ))}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Panel>
  );
}
