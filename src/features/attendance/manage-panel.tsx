import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { downloadCsv, toCsv } from "@/features/pos/csv";
import { useRecordAction } from "@/lib/database";
import { formatDateTime, manilaToday, startOfMonth } from "@/lib/dates";
import { computeDays, defaultSettings } from "@/features/payroll/pay";
import {
  addEvent,
  approveDay,
  attendanceQuery,
  fixEvent,
  readPhoto,
  removeEvent,
  setStaff,
} from "./attendance-service";
import {
  hoursText,
  kindName,
  summarise,
  type ClockEvent,
  type ClockPerson,
  type Kind,
  type WorkDay,
} from "./hours";

/** What a date-and-time box holds is Manila time. */
const toTimestamp = (value: string) => new Date(`${value}:00+08:00`).toISOString();
const toBox = (timestamp: string) =>
  new Date(Date.parse(timestamp) + 8 * 3_600_000).toISOString().slice(0, 16);

const dayFile = (days: WorkDay[]) =>
  toCsv([
    ["Name", "Date", "Time in", "Time out", "Break (minutes)", "Hours", "Late (minutes)"],
    ...days.map((day) => [
      day.name,
      day.day,
      formatDateTime(day.timeIn),
      day.timeOut ? formatDateTime(day.timeOut) : "",
      String(day.breakMinutes),
      day.workMinutes === null ? "Missing time" : day.workMinutes / 60,
      String(day.lateMinutes),
    ]),
  ]);

/** For the manager: PINs and start times, hours worked, and corrections. */
export function ManagePanel({ branchId }: { branchId: string }) {
  const [from, setFrom] = useState(() => startOfMonth(manilaToday()));
  const [to, setTo] = useState(() => manilaToday());
  const report = useQuery({
    ...attendanceQuery(branchId, from, to),
    enabled: from !== "" && to !== "",
  });
  const data = report.data;
  const summary = data && summarise(data.staff, data.events, from, to);

  return (
    <>
      <Panel
        title="Hours worked"
        description="Late means more than 5 minutes after the start time."
      >
        <div className="flex flex-wrap gap-3">
          <FormField
            label="From"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <FormField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        {!summary || !data ? (
          <p className="mt-3 text-muted-foreground">{report.error?.message ?? "Loading…"}</p>
        ) : (
          <>
            <ul className="mt-3 divide-y">
              {summary.totals.map((total) => (
                <li key={total.employeeId} className="flex flex-wrap justify-between gap-2 py-2">
                  <span className="font-medium">{total.name}</span>
                  <span className="tabular-nums">
                    {total.days} {total.days === 1 ? "day" : "days"}, {hoursText(total.workMinutes)}
                    , late {total.lates}
                    {total.incomplete > 0 && (
                      <strong className="text-destructive">
                        , {total.incomplete} missing time
                      </strong>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {summary.days.length === 0 && (
              <p className="text-muted-foreground">No time in on these dates.</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="outline"
                className="h-11 bg-card"
                disabled={summary.days.length === 0}
                onClick={() =>
                  downloadCsv(`rrms-hours-${from}-to-${to}.csv`, dayFile(summary.days))
                }
              >
                Download for Excel
              </Button>
              <AddTap branchId={branchId} staff={data.staff} />
            </div>
            <ul className="mt-4 divide-y">
              {[...summary.days].reverse().map((day) => (
                <li key={day.events[0]!.id} className="py-3">
                  <p className="font-medium">
                    {day.name}, {day.day}
                    {day.lateMinutes > 0 && (
                      <span className="text-destructive"> (late {day.lateMinutes} min)</span>
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {day.workMinutes === null
                      ? "Missing time out or end of break"
                      : hoursText(day.workMinutes)}
                  </p>
                  <ul>
                    {day.events.map((event) => (
                      <Tap key={event.id} event={event} />
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>

      {data && <Approvals branchId={branchId} data={data} from={from} to={to} />}

      <Panel title="PINs and schedules" description="Leave the PIN empty to keep the old one.">
        <ul className="divide-y">
          {data?.staff.map((person) => (
            <StaffRow key={person.employeeId} branchId={branchId} person={person} />
          ))}
        </ul>
      </Panel>
    </>
  );
}

type Report = Awaited<ReturnType<NonNullable<ReturnType<typeof attendanceQuery>["queryFn"]>>>;

/** Days where someone left before their end time, or stayed after it. */
function Approvals({
  branchId,
  data,
  from,
  to,
}: {
  branchId: string;
  data: Report;
  from: string;
  to: string;
}) {
  const save = useRecordAction(approveDay);
  const [problem, setProblem] = useState<string | null>(null);
  const rows = data.staff.flatMap((person) =>
    computeDays(
      { ...person, rate: null },
      { ...data, holidays: [], settings: defaultSettings },
      from,
      to,
    )
      .filter((day) => day.earlyMinutes > 0 || day.overtimeMinutes > 0)
      .map((day) => ({ person, day })),
  );
  if (rows.length === 0) return null;

  return (
    <Panel
      title="Early out and overtime"
      description="Not approved: early out is under time, and overtime is not paid."
    >
      <FormError message={problem} />
      <ul className="divide-y">
        {rows.map(({ person, day }) => {
          const change = (next: { earlyOut?: boolean; overtime?: boolean }) => {
            setProblem(null);
            save
              .mutateAsync({
                branchId,
                employeeId: person.employeeId,
                day: day.day,
                earlyOut: day.earlyOutApproved,
                overtime: day.overtimeApproved,
                ...next,
              })
              .catch((error: Error) => setProblem(error.message));
          };
          return (
            <li
              key={`${person.employeeId} ${day.day}`}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <span className="font-medium">
                {person.name}, {day.day}
              </span>
              <span className="flex flex-wrap gap-2">
                {day.earlyMinutes > 0 && (
                  <Button
                    variant={day.earlyOutApproved ? "default" : "outline"}
                    className="h-11"
                    aria-pressed={day.earlyOutApproved}
                    disabled={save.isPending}
                    onClick={() => change({ earlyOut: !day.earlyOutApproved })}
                  >
                    {day.earlyOutApproved ? "✓ Approved" : "Approve"} early out (
                    {hoursText(day.earlyMinutes)})
                  </Button>
                )}
                {day.overtimeMinutes > 0 && (
                  <Button
                    variant={day.overtimeApproved ? "default" : "outline"}
                    className="h-11"
                    aria-pressed={day.overtimeApproved}
                    disabled={save.isPending}
                    onClick={() => change({ overtime: !day.overtimeApproved })}
                  >
                    {day.overtimeApproved ? "✓ Approved" : "Approve"} overtime (
                    {hoursText(day.overtimeMinutes)})
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function StaffRow({ branchId, person }: { branchId: string; person: ClockPerson }) {
  const save = useRecordAction(setStaff);
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <li className="py-3">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setProblem(null);
          save
            .mutateAsync({
              branchId,
              employeeId: person.employeeId,
              start: start ?? person.startTime ?? "",
              end: end ?? person.endTime ?? "",
              pin,
            })
            .then(() => {
              setPin("");
              setStart(null);
              setEnd(null);
              toast.success(`Saved for ${person.name}.`);
            })
            .catch((error: Error) => setProblem(error.message));
        }}
      >
        <span className="min-w-32 font-medium">
          {person.name}
          {!person.hasPin && <span className="block text-sm text-destructive">No PIN yet</span>}
        </span>
        <FormField
          label="Start time"
          type="time"
          value={start ?? person.startTime ?? ""}
          onChange={(event) => setStart(event.target.value)}
        />
        <FormField
          label="End time"
          type="time"
          value={end ?? person.endTime ?? ""}
          onChange={(event) => setEnd(event.target.value)}
        />
        <FormField
          label="New PIN"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]{4}"
          maxLength={4}
          value={pin}
          onChange={(event) => setPin(event.target.value)}
        />
        <Button type="submit" className="h-11" disabled={save.isPending}>
          Save
        </Button>
      </form>
      <FormError message={problem} />
    </li>
  );
}

function Tap({ event }: { event: ClockEvent }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm">
      <span>
        {kindName[event.kind]}: {formatDateTime(event.at)}
        {event.editReason && (
          <span className="text-muted-foreground"> (changed: {event.editReason})</span>
        )}
      </span>
      <span className="flex gap-2">
        {event.hasPhoto && <Photo event={event} />}
        <FormDialog
          title={`Change ${kindName[event.kind].toLowerCase()}`}
          description={event.name}
          trigger={
            <Button variant="outline" className="h-11 bg-card">
              Change
            </Button>
          }
        >
          {(close) => <ChangeForm event={event} close={close} />}
        </FormDialog>
      </span>
    </li>
  );
}

function Photo({ event }: { event: ClockEvent }) {
  return (
    <FormDialog
      title={event.name}
      description={formatDateTime(event.at)}
      trigger={
        <Button variant="outline" className="h-11 bg-card">
          Photo
        </Button>
      }
    >
      {() => <PhotoView id={event.id} />}
    </FormDialog>
  );
}

function PhotoView({ id }: { id: string }) {
  const photo = useQuery({ queryKey: ["attendance", "photo", id], queryFn: () => readPhoto(id) });
  if (!photo.data) {
    return <p>{photo.error?.message ?? (photo.isPending ? "Loading…" : "Photo deleted.")}</p>;
  }
  return <img src={photo.data} alt="Taken at time in" className="w-full rounded-lg" />;
}

function ChangeForm({ event, close }: { event: ClockEvent; close: () => void }) {
  const fix = useRecordAction(fixEvent);
  const remove = useRecordAction(removeEvent);
  const [at, setAt] = useState(() => toBox(event.at));
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const done = (action: Promise<unknown>) =>
    action.then(close).catch((error: Error) => setProblem(error.message));

  return (
    <form
      className="space-y-4"
      onSubmit={(submitted) => {
        submitted.preventDefault();
        setProblem(null);
        void done(fix.mutateAsync({ id: event.id, at: toTimestamp(at), reason }));
      }}
    >
      <FormField
        label="Correct date and time"
        type="datetime-local"
        required
        value={at}
        onChange={(e) => setAt(e.target.value)}
      />
      <FormField label="Why?" required value={reason} onChange={(e) => setReason(e.target.value)} />
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={fix.isPending}>
        Save time
      </Button>
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full bg-card"
        disabled={remove.isPending}
        onClick={() => void done(remove.mutateAsync({ id: event.id, reason }))}
      >
        Remove this entry
      </Button>
    </form>
  );
}

function AddTap({ branchId, staff }: { branchId: string; staff: readonly ClockPerson[] }) {
  if (staff.length === 0) return null;
  return (
    <FormDialog
      title="Add a missing time"
      description="For someone who forgot to tap."
      trigger={
        <Button variant="outline" className="h-11 bg-card">
          Add a missing time
        </Button>
      }
    >
      {(close) => <AddForm branchId={branchId} staff={staff} close={close} />}
    </FormDialog>
  );
}

function AddForm({
  branchId,
  staff,
  close,
}: {
  branchId: string;
  staff: readonly ClockPerson[];
  close: () => void;
}) {
  const add = useRecordAction(addEvent);
  const [id] = useState(() => crypto.randomUUID());
  const [employeeId, setEmployeeId] = useState(staff[0]!.employeeId);
  const [kind, setKind] = useState<Kind>("out");
  const [at, setAt] = useState("");
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(null);
        add
          .mutateAsync({ id, branchId, employeeId, kind, at: toTimestamp(at), reason })
          .then(close)
          .catch((error: Error) => setProblem(error.message));
      }}
    >
      <SelectField
        label="Staff"
        value={employeeId}
        options={staff.map((person) => ({ value: person.employeeId, label: person.name }))}
        onChange={setEmployeeId}
      />
      <SelectField
        label="What"
        value={kind}
        options={(Object.keys(kindName) as Kind[]).map((k) => ({ value: k, label: kindName[k] }))}
        onChange={(next) => setKind(next as Kind)}
      />
      <FormField
        label="Date and time"
        type="datetime-local"
        required
        value={at}
        onChange={(e) => setAt(e.target.value)}
      />
      <FormField label="Why?" required value={reason} onChange={(e) => setReason(e.target.value)} />
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={add.isPending}>
        Add
      </Button>
    </form>
  );
}
