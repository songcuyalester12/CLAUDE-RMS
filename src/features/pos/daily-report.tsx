import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { createPortal } from "react-dom";

import { FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { business } from "@/config/business";
import { formatDateTime, manilaToday } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { reportQuery } from "./pos-service";
import { reportCsv, shortOrOver, totals, type DailyReport } from "./report";

function download(report: DailyReport, date: string) {
  // The first character tells Excel the file is UTF-8, so ₱ and ñ read correctly.
  const file = new Blob(["\uFEFF", reportCsv(report, date)], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `rrms-report-${date}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

/** One day's sales, cash and shifts. */
export function DailyReportPanel({ branchId }: { branchId: string }) {
  const [date, setDate] = useState(() => manilaToday());
  const report = useQuery({ ...reportQuery(branchId, date), enabled: date !== "" });
  const data = report.data;
  return (
    <Panel title="Daily report">
      <div className="max-w-xs">
        <FormField
          label="Date"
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
          <Figures report={data} />
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" className="h-11 bg-card" onClick={() => window.print()}>
              Print report
            </Button>
            <Button variant="outline" className="h-11 bg-card" onClick={() => download(data, date)}>
              Download for Excel
            </Button>
          </div>
          {createPortal(
            <div className="print-slip">
              <p>
                <strong>{business.shortName}</strong>
              </p>
              <p>Daily report, {date}</p>
              <hr />
              <Figures report={data} narrow />
            </div>,
            document.body,
          )}
        </>
      )}
    </Panel>
  );
}

function Figures({ report, narrow = false }: { report: DailyReport; narrow?: boolean }) {
  return (
    <div className="mt-4 space-y-4 tabular-nums">
      <dl className={narrow ? "grid grid-cols-2 gap-2" : "grid grid-cols-2 gap-3 md:grid-cols-4"}>
        {[
          ["Paid orders", String(report.orders)],
          ...totals(report).map(([label, value]) => [label, pesoExact(value)]),
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <List title="Shifts" empty="No shift on this day.">
        {report.shifts.map((shift) => (
          <li key={shift.id} className="py-2">
            <p className="font-medium">
              {shift.openedBy}, {formatDateTime(shift.openedAt)}
              {shift.closedAt ? ` to ${formatDateTime(shift.closedAt)}` : ""}
            </p>
            <p className="text-sm">
              Started with {pesoExact(shift.openingCash)}, should be {pesoExact(shift.expected)}
              {shift.counted !== null && `, counted ${pesoExact(shift.counted)}`}.{" "}
              <strong>{shortOrOver(shift.difference)}</strong>
              {shift.note && ` (${shift.note})`}
            </p>
          </li>
        ))}
      </List>

      <List title="Cash taken out" empty="None.">
        {report.cashOuts.map((out, index) => (
          <li key={index} className="flex justify-between gap-3 py-2">
            <span>
              {out.reason} ({out.by})
            </span>
            <span>{pesoExact(out.amount)}</span>
          </li>
        ))}
      </List>

      <List title="Cancelled dishes" empty="None.">
        {report.cancellations.map((cancel, index) => (
          <li key={index} className="py-2">
            <p>
              {cancel.reference}: {cancel.items.join(", ")}
            </p>
            <p className="text-sm text-muted-foreground">
              {cancel.reason}
              {cancel.refund > 0 && `, returned ${pesoExact(cancel.refund)}`}
            </p>
          </li>
        ))}
      </List>
    </div>
  );
}

function List({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: React.ReactNode[];
}) {
  return (
    <section>
      <h3 className="font-semibold">{title}</h3>
      {children.length === 0 ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y">{children}</ul>
      )}
    </section>
  );
}
