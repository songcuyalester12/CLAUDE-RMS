/** The owner or manager counts the real money for a day and compares it with the system. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { formatDateTime, manilaToday } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { MoneyCounter } from "./money-counter";
import { methodName } from "./payments";
import { dayCheckQuery, saveDayCheck, type DayCheck } from "./pos-service";
import { usePayWays } from "./pay-ways";

const difference = (amount: number) =>
  Math.abs(amount) < 0.005
    ? "Matches"
    : amount < 0
      ? `Short ${pesoExact(-amount)}`
      : `Over ${pesoExact(amount)}`;

export function DayCheckPanel({ branchId }: { branchId: string }) {
  usePayWays(branchId);
  const [date, setDate] = useState(() => manilaToday());
  const query = useQuery({ ...dayCheckQuery(branchId, date), enabled: date !== "" });
  const data = query.data;
  return (
    <Panel
      title="Daily cash check"
      description="Count the real money for each way of paying. Do not count the starting cash in the drawer."
    >
      <div className="max-w-xs">
        <FormField
          label="Day to check"
          type="date"
          max={manilaToday()}
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </div>
      {!data ? (
        <p className="mt-3 text-muted-foreground">{query.error?.message ?? "Loading…"}</p>
      ) : (
        <>
          {/* A new form for each day and each save, so typed amounts never carry over. */}
          <CountForm
            key={`${branchId} ${date} ${data.checkedAt}`}
            branchId={branchId}
            date={date}
            data={data}
          />
          {data.history.length > 0 && (
            <div className="mt-6">
              <h3 className="font-semibold">Past checks</h3>
              <ul className="divide-y">
                {data.history.map((past) => (
                  <li key={past.date}>
                    <button
                      type="button"
                      className="min-h-11 w-full py-2 text-left hover:bg-muted"
                      onClick={() => setDate(past.date)}
                    >
                      <span className="flex justify-between gap-3">
                        <span className="font-medium">{past.date}</span>
                        <span>{difference(past.difference)}</span>
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        By {past.by}
                        {past.reasons.length > 0 && `: ${past.reasons.join(", ")}`}
                        {past.changed && ". Sales changed after this check."}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

function CountForm({ branchId, date, data }: { branchId: string; date: string; data: DayCheck }) {
  const save = useRecordAction(saveDayCheck);
  const [problem, setProblem] = useState<string | null>(null);
  const [counted, setCounted] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      data.lines.map((line) => [
        line.method,
        // Nothing to count where the system expects nothing.
        line.actual !== null ? String(line.actual) : line.expected === 0 ? "0" : "",
      ]),
    ),
  );
  const [reasons, setReasons] = useState<Record<string, string>>(() =>
    Object.fromEntries(data.lines.map((line) => [line.method, line.reason ?? ""])),
  );
  const rows = data.lines.map((line) => {
    const typed = counted[line.method] ?? "";
    const gap = typed === "" ? null : Number(typed) - line.expected;
    return { ...line, typed, gap, wrong: gap !== null && Math.abs(gap) >= 0.005 };
  });
  const total = rows.reduce((sum, row) => sum + (row.gap ?? 0), 0);

  return (
    <form
      className="mt-3 space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(null);
        save
          .mutateAsync({
            branchId,
            date,
            lines: rows.map((row) => ({
              method: row.method,
              expected: row.expected,
              actual: Number(row.typed),
              reason: row.wrong ? (reasons[row.method] ?? "") : null,
            })),
          })
          .then(() => toast.success("Cash check saved."))
          .catch((error: Error) => setProblem(error.message));
      }}
    >
      {data.checkedBy && data.checkedAt && (
        <p className="text-sm text-muted-foreground">
          Checked by {data.checkedBy}, {formatDateTime(data.checkedAt)}.
        </p>
      )}
      {data.changed && (
        <p className="text-sm font-medium text-warning">
          Sales changed after this check. Count again and save.
        </p>
      )}
      {rows.map((row) => (
        <div key={row.method} className="space-y-2 rounded-lg border p-3">
          <div className="flex justify-between gap-3">
            <span className="font-semibold">{methodName(row.method)}</span>
            <span className="text-sm">System says {pesoExact(row.expected)}</span>
          </div>
          {row.method === "cash" && (
            <MoneyCounter
              title={`Daily cash check, ${date}`}
              expected={row.expected}
              onTotal={(sum) => setCounted((all) => ({ ...all, cash: String(sum) }))}
            />
          )}
          <FormField
            label={`${methodName(row.method)} counted (₱)`}
            type="number"
            inputMode="decimal"
            step={0.01}
            min={0}
            required
            value={row.typed}
            onChange={(event) => setCounted({ ...counted, [row.method]: event.target.value })}
            {...(row.gap !== null && { hint: difference(row.gap) })}
          />
          {row.wrong && (
            <FormField
              label={`Why is ${methodName(row.method)} different?`}
              required
              minLength={3}
              value={reasons[row.method] ?? ""}
              onChange={(event) => setReasons({ ...reasons, [row.method]: event.target.value })}
            />
          )}
        </div>
      ))}
      {rows.every((row) => row.gap !== null) && (
        <p className="text-lg font-semibold">All together: {difference(total)}</p>
      )}
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending ? "Saving…" : data.checkedAt ? "Save a new count" : "Save cash check"}
      </Button>
    </form>
  );
}
