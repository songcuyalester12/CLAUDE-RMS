import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { business } from "@/config/business";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { hoursText } from "@/features/attendance/hours";
import { downloadCsv, toCsv } from "@/features/pos/csv";
import { useRecordAction } from "@/lib/database";
import { addDays, formatRange, manilaToday } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { computeWeek, type PayDay, type PayWeek } from "./pay";
import {
  deductionName,
  payWeek,
  setHoliday,
  setRate,
  setSettings,
  voidPayslip,
  weekQuery,
  type Deductions,
  type Payslip,
  type WeekData,
} from "./payroll-service";

const mondayOf = (day: string) =>
  addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

export function PayrollPage() {
  const { access, can } = useAccess();
  const branches = access.branches.filter((branch) => branch.isActive);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [weekStart, setWeekStart] = useState(() => mondayOf(manilaToday()));
  const week = useQuery({
    ...weekQuery(branchId, weekStart),
    enabled: branchId !== "" && can("payroll.manage"),
  });

  if (!can("payroll.manage")) return <EmptyNote>Only the owner can see salaries.</EmptyNote>;
  if (!branchId) return <EmptyNote>You are not assigned to an active branch.</EmptyNote>;

  return (
    <div className="space-y-4">
      <PageIntro title="Weekly Salary" />
      <div className="flex flex-wrap items-end gap-3">
        {branches.length > 1 && (
          <SelectField
            label="Branch"
            value={branchId}
            options={branches.map((branch) => ({
              value: branch.id,
              label: branchLabel(branch, access.branches),
            }))}
            onChange={setBranchId}
          />
        )}
        <FormField
          label="Any day of the week"
          type="date"
          value={weekStart}
          onChange={(event) => {
            if (event.target.value) setWeekStart(mondayOf(event.target.value));
          }}
        />
        <p className="py-2 font-medium">
          Monday to Sunday: {formatRange(weekStart, addDays(weekStart, 6))}
        </p>
      </div>
      {!week.data ? (
        <EmptyNote>{week.error?.message ?? "Loading…"}</EmptyNote>
      ) : (
        <Week
          key={`${branchId} ${weekStart}`}
          branchId={branchId}
          weekStart={weekStart}
          data={week.data}
        />
      )}
    </div>
  );
}

const slipRows = (slip: Payslip): [string, number][] => [
  ["Pay for hours worked", slip.gross],
  ["Other pay", slip.additions],
  ...(Object.keys(deductionName) as (keyof Deductions)[]).map((key): [string, number] => [
    deductionName[key],
    -slip.deductions[key],
  ]),
];

function Week({
  branchId,
  weekStart,
  data,
}: {
  branchId: string;
  weekStart: string;
  data: WeekData;
}) {
  const [printing, setPrinting] = useState<Payslip | null>(null);
  const weeks = computeWeek({ weekStart, ...data });
  const dates = formatRange(weekStart, addDays(weekStart, 6));

  useEffect(() => {
    if (!printing) return;
    window.print();
    setPrinting(null);
  }, [printing]);

  const download = () => {
    const rows = weeks.map((week) => {
      const slip = data.payslips.find((p) => p.employeeId === week.employeeId);
      return [
        slip?.details.name ?? week.name,
        slip?.details.rate ?? week.rate,
        slip?.gross ?? week.gross,
        slip?.additions ?? "",
        slip ? Object.values(slip.deductions).reduce((sum, amount) => sum + amount, 0) : "",
        slip?.net ?? "",
        slip ? "Paid" : "Not paid",
      ];
    });
    downloadCsv(
      `rrms-salary-${weekStart}.csv`,
      toCsv([
        ["Name", "Rate per hour", "Pay", "Other pay", "Deductions", "Net pay", "Status"],
        ...rows,
      ]),
    );
  };

  return (
    <>
      {weeks.length === 0 && <EmptyNote>No staff in this branch.</EmptyNote>}
      {weeks.map((week) => {
        const slip = data.payslips.find((p) => p.employeeId === week.employeeId);
        return slip ? (
          <PaidCard key={week.employeeId} slip={slip} onPrint={() => setPrinting(slip)} />
        ) : (
          <StaffCard key={week.employeeId} branchId={branchId} weekStart={weekStart} week={week} />
        );
      })}
      <Button variant="outline" className="h-11 bg-card" onClick={download}>
        Download for Excel
      </Button>
      <Holidays branchId={branchId} weekStart={weekStart} data={data} />
      <Percentages branchId={branchId} settings={data.settings} />
      {printing &&
        createPortal(
          <div className="print-slip">
            <p>
              <strong>{business.shortName}</strong>
            </p>
            <p>Payslip, {dates}</p>
            <p>
              {printing.details.name}, {pesoExact(printing.details.rate)} per hour
            </p>
            <hr />
            {printing.details.days.map((day) => (
              <p key={day.day}>
                {day.day}: {dayText(day)} = {pesoExact(day.total)}
              </p>
            ))}
            <hr />
            {slipRows(printing)
              .filter(([, amount]) => amount !== 0)
              .map(([label, amount]) => (
                <p key={label}>
                  {label}: {pesoExact(amount)}
                </p>
              ))}
            <p>
              <strong>Net pay: {pesoExact(printing.net)}</strong>
            </p>
            <p>Received by: ______________</p>
          </div>,
          document.body,
        )}
    </>
  );
}

function dayText(day: {
  regularMinutes: number;
  lateMinutes: number;
  underMinutes: number;
  paidOvertimeMinutes: number;
  holiday: PayDay["holiday"];
}) {
  return [
    hoursText(day.regularMinutes),
    day.paidOvertimeMinutes > 0 && `overtime ${hoursText(day.paidOvertimeMinutes)}`,
    day.lateMinutes > 0 && `late ${day.lateMinutes} min`,
    day.underMinutes > 0 && `under time ${hoursText(day.underMinutes)}`,
    day.holiday && (day.holiday === "regular" ? "regular holiday" : "special day"),
  ]
    .filter(Boolean)
    .join(", ");
}

function PaidCard({ slip, onPrint }: { slip: Payslip; onPrint: () => void }) {
  const undo = useRecordAction(voidPayslip);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Panel title={slip.details.name} description="Paid. This week is locked.">
      <p className="text-lg font-semibold">Net pay {pesoExact(slip.net)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" className="h-11 bg-card" onClick={onPrint}>
          Print payslip
        </Button>
        <FormDialog
          title="Undo paid"
          description={slip.details.name}
          trigger={
            <Button variant="outline" className="h-11 bg-card">
              Undo paid
            </Button>
          }
        >
          {(close) => (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                undo
                  .mutateAsync({ id: slip.id, reason })
                  .then(close)
                  .catch((error: Error) => setProblem(error.message));
              }}
            >
              <FormField
                label="Why?"
                required
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
              <FormError message={problem} />
              <Button type="submit" className="h-11 w-full" disabled={undo.isPending}>
                Undo paid
              </Button>
            </form>
          )}
        </FormDialog>
      </div>
    </Panel>
  );
}

const noDeductions: Record<keyof Deductions, string> = {
  cashAdvance: "",
  sss: "",
  philhealth: "",
  pagibig: "",
  other: "",
};

function StaffCard({
  branchId,
  weekStart,
  week,
}: {
  branchId: string;
  weekStart: string;
  week: PayWeek;
}) {
  const saveRate = useRecordAction(setRate);
  const pay = useRecordAction(payWeek);
  const [id] = useState(() => crypto.randomUUID());
  const [rate, setRateText] = useState<string | null>(null);
  const [typed, setTyped] = useState(noDeductions);
  const [other, setOther] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const deductions = Object.fromEntries(
    Object.entries(typed).map(([key, value]) => [key, Number(value) || 0]),
  ) as Deductions;
  const additions = Number(other) || 0;
  const net = week.gross + additions - Object.values(deductions).reduce((a, b) => a + b, 0);
  const blocked = week.noRate
    ? "Set the rate per hour first."
    : week.problems > 0
      ? "Fix the missing time in Time Clock first."
      : addDays(weekStart, 6) > manilaToday()
        ? "You can mark it paid on Sunday or later."
        : week.gross + additions === 0
          ? "Nothing to pay."
          : null;

  return (
    <Panel title={week.name}>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setProblem(null);
          saveRate
            .mutateAsync({ branchId, employeeId: week.employeeId, rate: Number(rate) })
            .then(() => {
              setRateText(null);
              toast.success(`Rate saved for ${week.name}.`);
            })
            .catch((error: Error) => setProblem(error.message));
        }}
      >
        <FormField
          label="Rate per hour"
          type="number"
          inputMode="decimal"
          min="0.01"
          step="0.01"
          required
          value={rate ?? (week.noRate ? "" : String(week.rate))}
          onChange={(event) => setRateText(event.target.value)}
        />
        <Button type="submit" variant="outline" className="h-11 bg-card">
          Save rate
        </Button>
      </form>
      {week.noSchedule && (
        <p className="mt-2 text-sm text-destructive">
          No start and end time yet, so late, early out and overtime are not counted. Set them in
          Time Clock.
        </p>
      )}
      <ul className="mt-3 divide-y">
        {week.days.map((day) => (
          <li key={day.day} className="flex flex-wrap justify-between gap-2 py-2">
            <span>
              {day.day}:{" "}
              {day.missing ? (
                <strong className="text-destructive">missing time out or end of break</strong>
              ) : (
                dayText(day)
              )}
              {day.overtimeMinutes > day.paidOvertimeMinutes && (
                <span className="text-muted-foreground">
                  {" "}
                  (overtime {hoursText(day.overtimeMinutes)} not approved)
                </span>
              )}
            </span>
            <span className="tabular-nums">{pesoExact(day.total)}</span>
          </li>
        ))}
      </ul>
      {week.days.length === 0 && <p className="text-muted-foreground">No time in this week.</p>}
      <p className="mt-2 text-right font-medium">Pay for hours {pesoExact(week.gross)}</p>

      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
        <FormField
          label="Other pay (add)"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={other}
          onChange={(event) => setOther(event.target.value)}
        />
        {(Object.keys(deductionName) as (keyof Deductions)[]).map((key) => (
          <FormField
            key={key}
            label={deductionName[key]}
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={typed[key]}
            onChange={(event) => setTyped({ ...typed, [key]: event.target.value })}
          />
        ))}
      </div>
      <p className="mt-3 text-lg font-semibold">Net pay {pesoExact(net)}</p>
      <FormError message={problem} />
      {blocked && <p className="text-sm text-muted-foreground">{blocked}</p>}
      <FormDialog
        title="Mark paid?"
        description={`${week.name}: ${pesoExact(net)}`}
        trigger={
          <Button className="mt-2 h-11 self-start" disabled={blocked !== null}>
            Mark paid
          </Button>
        }
      >
        {(close) => (
          <Button
            className="h-11 w-full"
            disabled={pay.isPending}
            onClick={() => {
              setProblem(null);
              pay
                .mutateAsync({
                  id,
                  branchId,
                  employeeId: week.employeeId,
                  weekStart,
                  gross: week.gross,
                  additions,
                  deductions,
                  details: {
                    name: week.name,
                    rate: week.rate,
                    days: week.days.map((day) => ({
                      day: day.day,
                      regularMinutes: day.regularMinutes,
                      lateMinutes: day.lateMinutes,
                      underMinutes: day.underMinutes,
                      paidOvertimeMinutes: day.paidOvertimeMinutes,
                      holiday: day.holiday,
                      total: day.total,
                    })),
                  },
                })
                .catch((error: Error) => setProblem(error.message))
                .finally(close);
            }}
          >
            Yes, paid
          </Button>
        )}
      </FormDialog>
    </Panel>
  );
}

const kinds = { none: "Ordinary day", regular: "Regular holiday", special: "Special day" } as const;

function Holidays({
  branchId,
  weekStart,
  data,
}: {
  branchId: string;
  weekStart: string;
  data: WeekData;
}) {
  const save = useRecordAction(setHoliday);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Panel title="Holidays this week" description="Choose before you mark anyone paid.">
      <FormError message={problem} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        {Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)).map((day) => (
          <SelectField
            key={day}
            label={day}
            value={data.holidays.find((holiday) => holiday.day === day)?.kind ?? "none"}
            options={Object.entries(kinds).map(([value, label]) => ({ value, label }))}
            onChange={(next) => {
              setProblem(null);
              save
                .mutateAsync({
                  branchId,
                  day,
                  kind: next === "regular" || next === "special" ? next : null,
                })
                .catch((error: Error) => setProblem(error.message));
            }}
          />
        ))}
      </div>
    </Panel>
  );
}

const percentNames: Record<keyof WeekData["settings"], string> = {
  overtimePct: "Overtime",
  regularHolidayPct: "Regular holiday",
  specialDayPct: "Special day",
  holidayOvertimePct: "Holiday overtime",
  nightPct: "Night add-on (10 PM to 6 AM)",
};

function Percentages({ branchId, settings }: { branchId: string; settings: WeekData["settings"] }) {
  const save = useRecordAction(setSettings);
  const [typed, setTyped] = useState<Partial<Record<keyof WeekData["settings"], string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const keys = Object.keys(percentNames) as (keyof WeekData["settings"])[];
  return (
    <Panel
      title="Pay percentages"
      description="125 means 125% of the hourly rate. Holiday overtime is on top of the holiday rate."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setProblem(null);
          const next = Object.fromEntries(
            keys.map((key) => [key, Number(typed[key] ?? settings[key])]),
          ) as WeekData["settings"];
          save
            .mutateAsync({ branchId, settings: next })
            .then(() => {
              setTyped({});
              toast.success("Percentages saved.");
            })
            .catch((error: Error) => setProblem(error.message));
        }}
      >
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {keys.map((key) => (
            <FormField
              key={key}
              label={percentNames[key]}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              required
              value={typed[key] ?? String(settings[key])}
              onChange={(event) => setTyped({ ...typed, [key]: event.target.value })}
            />
          ))}
        </div>
        <FormError message={problem} />
        <Button type="submit" className="mt-3 h-11" disabled={save.isPending}>
          Save percentages
        </Button>
      </form>
    </Panel>
  );
}
