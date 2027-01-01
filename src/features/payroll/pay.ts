/** Turns a week of time-clock taps into pay. The rules are in the weekly salary design. */
import { summarise, type ClockEvent } from "@/features/attendance/hours";
import { addDays } from "@/lib/dates";

export interface PayPerson {
  employeeId: string;
  name: string;
  startTime: string | null;
  endTime: string | null;
  rate: number | null;
}

export interface Approval {
  employeeId: string;
  day: string;
  earlyOut: boolean;
  overtime: boolean;
}

export interface Holiday {
  day: string;
  kind: "regular" | "special";
}

/** Percentages of the hourly rate. Night is added on top. */
export interface PaySettings {
  overtimePct: number;
  regularHolidayPct: number;
  specialDayPct: number;
  holidayOvertimePct: number;
  nightPct: number;
}

export const defaultSettings: PaySettings = {
  overtimePct: 125,
  regularHolidayPct: 200,
  specialDayPct: 130,
  holidayOvertimePct: 130,
  nightPct: 10,
};

export interface PayDay {
  day: string;
  timeIn: string;
  timeOut: string | null;
  missing: boolean;
  holiday: Holiday["kind"] | null;
  regularMinutes: number;
  lateMinutes: number;
  /** Left before the end time, approved or not. */
  earlyMinutes: number;
  /** Early minutes that are not paid. */
  underMinutes: number;
  overtimeMinutes: number;
  paidOvertimeMinutes: number;
  nightMinutes: number;
  earlyOutApproved: boolean;
  overtimeApproved: boolean;
  total: number;
}

export interface PayWeek {
  employeeId: string;
  name: string;
  rate: number;
  noRate: boolean;
  noSchedule: boolean;
  /** Days with a missing time out or end of break. */
  problems: number;
  days: PayDay[];
  gross: number;
}

export interface WeekInput {
  weekStart: string;
  staff: readonly PayPerson[];
  events: readonly ClockEvent[];
  approvals: readonly Approval[];
  holidays: readonly Holiday[];
  settings: PaySettings;
}

const grace = 5;
const minute = 60_000;
type Span = [number, number];

const roundCents = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100;

const overlap = ([a, b]: Span, [c, d]: Span) => Math.max(0, Math.min(b, d) - Math.max(a, c));

/** The span with the breaks cut out. */
function without([from, to]: Span, breaks: Span[]): Span[] {
  let pieces: Span[] = to > from ? [[from, to]] : [];
  for (const [start, end] of breaks) {
    pieces = pieces.flatMap(
      ([a, b]) =>
        [
          [a, Math.min(b, start)],
          [Math.max(a, end), b],
        ].filter(([c, d]) => d! > c!) as Span[],
    );
  }
  return pieces;
}

const length = (pieces: Span[]) => pieces.reduce((sum, [a, b]) => sum + (b - a), 0) / minute;

/** Minutes between 10 PM and 6 AM, Manila time. */
function nightLength(pieces: Span[], day: string): number {
  const midnight = Date.parse(`${day}T00:00:00+08:00`);
  const hour = 60 * minute;
  const nights: Span[] = [-2, 22, 46].map((start) => [
    midnight + start * hour,
    midnight + (start + 8) * hour,
  ]);
  return (
    pieces.reduce(
      (sum, piece) => sum + nights.reduce((s, night) => s + overlap(piece, night), 0),
      0,
    ) / minute
  );
}

interface Worked {
  day: string;
  timeIn: string;
  timeOut: string | null;
  missing: boolean;
  breaks: Span[];
}

/** One row a day: a time out and a later time in on the same day is a break. */
function workedDays(events: readonly ClockEvent[], from: string, to: string): Worked[] {
  const { days: shifts } = summarise([], events, from, to);
  const byDay = new Map<string, typeof shifts>();
  for (const shift of shifts) byDay.set(shift.day, [...(byDay.get(shift.day) ?? []), shift]);
  return [...byDay.entries()].map(([day, parts]) => {
    const breaks: Span[] = [];
    parts.forEach((part, index) => {
      let start: number | null = null;
      for (const event of part.events) {
        if (event.kind === "break_out") start = Date.parse(event.at);
        if (event.kind === "break_in" && start !== null) {
          breaks.push([start, Date.parse(event.at)]);
          start = null;
        }
      }
      const before = parts[index - 1]?.timeOut;
      if (before) breaks.push([Date.parse(before), Date.parse(part.timeIn)]);
    });
    return {
      day,
      timeIn: parts[0]!.timeIn,
      timeOut: parts.at(-1)!.timeOut,
      missing: parts.some((part) => part.workMinutes === null),
      breaks,
    };
  });
}

function payDay(
  worked: Worked,
  person: PayPerson,
  approval: Approval | undefined,
  holiday: Holiday["kind"] | null,
  settings: PaySettings,
): PayDay {
  const { day, timeIn, timeOut, missing, breaks } = worked;
  const result: PayDay = {
    day,
    timeIn,
    timeOut,
    missing,
    holiday,
    regularMinutes: 0,
    lateMinutes: 0,
    earlyMinutes: 0,
    underMinutes: 0,
    overtimeMinutes: 0,
    paidOvertimeMinutes: 0,
    nightMinutes: 0,
    earlyOutApproved: approval?.earlyOut ?? false,
    overtimeApproved: approval?.overtime ?? false,
    total: 0,
  };
  if (missing || !timeOut) return { ...result, missing: true };

  const arrived = Date.parse(timeIn);
  const left = Date.parse(timeOut);
  let regular: Span = [arrived, left];
  let extra: Span = [left, left];

  if (person.startTime && person.endTime) {
    const start = Date.parse(`${day}T${person.startTime}:00+08:00`);
    const sameDay = Date.parse(`${day}T${person.endTime}:00+08:00`);
    const end =
      sameDay > start ? sameDay : Date.parse(`${addDays(day, 1)}T${person.endTime}:00+08:00`);
    const late = Math.floor((arrived - start) / minute);
    result.lateMinutes = late > grace ? Math.min(late, Math.floor((end - start) / minute)) : 0;
    result.earlyMinutes = Math.max(0, Math.floor((end - left) / minute));
    result.underMinutes = result.earlyOutApproved ? 0 : result.earlyMinutes;
    const paidFrom = result.lateMinutes ? arrived : start;
    const paidTo = result.earlyOutApproved ? end : Math.min(left, end);
    regular = [paidFrom, Math.max(paidFrom, paidTo)];
    extra = [Math.max(end, arrived), Math.max(end, left)];
  }

  const regularPieces = without(regular, breaks);
  const extraPieces = without(extra, breaks);
  result.regularMinutes = Math.round(length(regularPieces));
  result.overtimeMinutes = Math.floor(length(extraPieces));
  result.paidOvertimeMinutes = result.overtimeApproved ? result.overtimeMinutes : 0;
  const paid = result.overtimeApproved ? [...regularPieces, ...extraPieces] : regularPieces;
  result.nightMinutes = Math.round(nightLength(paid, day));

  const base =
    holiday === "regular"
      ? settings.regularHolidayPct
      : holiday === "special"
        ? settings.specialDayPct
        : 100;
  const over = holiday ? (base * settings.holidayOvertimePct) / 100 : settings.overtimePct;
  const perMinute = (person.rate ?? 0) / 60 / 100;
  result.total = roundCents(
    perMinute *
      (result.regularMinutes * base +
        result.paidOvertimeMinutes * over +
        (result.nightMinutes * base * settings.nightPct) / 100),
  );
  return result;
}

/** One person's days between two dates. */
export function computeDays(
  person: PayPerson,
  input: Pick<WeekInput, "events" | "approvals" | "holidays" | "settings">,
  from: string,
  to: string,
): PayDay[] {
  return workedDays(
    input.events.filter((event) => event.employeeId === person.employeeId),
    from,
    to,
  ).map((worked) =>
    payDay(
      worked,
      person,
      input.approvals.find((a) => a.employeeId === person.employeeId && a.day === worked.day),
      input.holidays.find((holiday) => holiday.day === worked.day)?.kind ?? null,
      input.settings,
    ),
  );
}

export function computeWeek(input: WeekInput): PayWeek[] {
  const last = addDays(input.weekStart, 6);
  return input.staff.map((person) => {
    const days = computeDays(person, input, input.weekStart, last);
    return {
      employeeId: person.employeeId,
      name: person.name,
      rate: person.rate ?? 0,
      noRate: person.rate === null,
      noSchedule: !person.startTime || !person.endTime,
      problems: days.filter((day) => day.missing).length,
      days,
      gross: roundCents(days.reduce((sum, day) => sum + day.total, 0)),
    };
  });
}
