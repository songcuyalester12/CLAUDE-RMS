/** What the staff meals cost, by day and month. The manager can cancel a wrong entry. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { formatDateTime, manilaToday } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { cancelMeal, mealReportQuery } from "./staff-meal-service";

export function StaffMealPanel({ branchId }: { branchId: string }) {
  const [date, setDate] = useState(() => manilaToday());
  const report = useQuery({ ...mealReportQuery(branchId, date), enabled: date !== "" });
  const cancel = useRecordAction(cancelMeal);
  const [asking, setAsking] = useState<string | null>(null);
  const data = report.data;
  return (
    <Panel title="Staff meals" description="What they cost. None of this is counted as a sale.">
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
          <ul className="mt-3 divide-y">
            {data.entries.map((entry) => (
              <li key={entry.id} className="py-2">
                <div className="flex justify-between gap-3">
                  <span className="font-medium">{entry.who}</span>
                  <span className={entry.cancelled ? "line-through" : "font-medium"}>
                    {pesoExact(entry.cost)}
                  </span>
                </div>
                <p className="text-sm">
                  {entry.kind === "money" ? "Money only" : entry.items.join(", ")}
                </p>
                <p className="text-sm text-muted-foreground">
                  By {entry.by}, {formatDateTime(entry.at)}
                  {entry.cancelled && ". Cancelled."}
                </p>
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
          {data.entries.length === 0 && (
            <p className="text-muted-foreground">No staff meals in this month.</p>
          )}
        </>
      )}
    </Panel>
  );
}
