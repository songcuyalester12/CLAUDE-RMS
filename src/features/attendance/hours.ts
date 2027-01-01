/** Turns time-clock taps into days worked, hours and lateness. */
export type Kind = "in" | "break_out" | "break_in" | "out";

export interface ClockEvent {
  id: string;
  employeeId: string;
  name: string;
  kind: Kind;
  at: string;
  hasPhoto: boolean;
  editReason: string | null;
}

export interface ClockPerson {
  employeeId: string;
  name: string;
  startTime: string | null;
  endTime?: string | null;
  hasPin: boolean;
}

export const kindName: Record<Kind, string> = {
  in: "Time in",
  break_out: "Break out",
  break_in: "Break in",
  out: "Time out",
};

/** Minutes after the start time that still count as on time. */
const grace = 5;

export interface WorkDay {
  employeeId: string;
  name: string;
  day: string;
  timeIn: string;
  timeOut: string | null;
  breakMinutes: number;
  /** Null when the time out, or the end of a break, is missing. */
  workMinutes: number | null;
  lateMinutes: number;
  events: ClockEvent[];
}

const manila = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function local(timestamp: string): { day: string; minutes: number } {
  const parts = Object.fromEntries(
    manila.formatToParts(new Date(timestamp)).map((part) => [part.type, part.value]),
  );
  return {
    day: `${parts["year"]}-${parts["month"]}-${parts["day"]}`,
    minutes: Number(parts["hour"]) * 60 + Number(parts["minute"]),
  };
}

const between = (start: string, end: string) =>
  Math.round((Date.parse(end) - Date.parse(start)) / 60_000);

function toDay(events: ClockEvent[]): WorkDay {
  const first = events[0]!;
  const out = events.find((event) => event.kind === "out");
  let breakMinutes = 0;
  let breakStart: string | null = null;
  for (const event of events) {
    if (event.kind === "break_out") breakStart = event.at;
    if (event.kind === "break_in" && breakStart) {
      breakMinutes += between(breakStart, event.at);
      breakStart = null;
    }
  }
  return {
    employeeId: first.employeeId,
    name: first.name,
    day: local(first.at).day,
    timeIn: first.at,
    timeOut: out?.at ?? null,
    breakMinutes,
    workMinutes: out && !breakStart ? between(first.at, out.at) - breakMinutes : null,
    lateMinutes: 0,
    events,
  };
}

export interface Total {
  employeeId: string;
  name: string;
  days: number;
  workMinutes: number;
  lates: number;
  incomplete: number;
}

export function summarise(
  staff: readonly ClockPerson[],
  events: readonly ClockEvent[],
  from: string,
  to: string,
): { days: WorkDay[]; totals: Total[] } {
  const sorted = [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const open = new Map<string, ClockEvent[]>();
  const groups: ClockEvent[][] = [];
  for (const event of sorted) {
    if (event.kind === "in") {
      const group = [event];
      groups.push(group);
      open.set(event.employeeId, group);
      continue;
    }
    const group = open.get(event.employeeId);
    if (!group) continue;
    group.push(event);
    if (event.kind === "out") open.delete(event.employeeId);
  }

  const days = groups
    .map(toDay)
    .filter((day) => day.day >= from && day.day <= to)
    .sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name));

  const seen = new Set<string>();
  for (const day of days) {
    const key = `${day.employeeId} ${day.day}`;
    const start = staff.find((person) => person.employeeId === day.employeeId)?.startTime;
    if (start && !seen.has(key)) {
      const [hours, minutes] = start.split(":").map(Number);
      const late = local(day.timeIn).minutes - (hours! * 60 + minutes!);
      day.lateMinutes = late > grace ? late : 0;
    }
    seen.add(key);
  }

  const totals = new Map<string, Total>();
  for (const day of days) {
    const total = totals.get(day.employeeId) ?? {
      employeeId: day.employeeId,
      name: day.name,
      days: 0,
      workMinutes: 0,
      lates: 0,
      incomplete: 0,
    };
    total.days = new Set(
      days.filter((d) => d.employeeId === day.employeeId).map((d) => d.day),
    ).size;
    total.workMinutes += day.workMinutes ?? 0;
    total.lates += day.lateMinutes > 0 ? 1 : 0;
    total.incomplete += day.workMinutes === null ? 1 : 0;
    totals.set(day.employeeId, total);
  }
  return { days, totals: [...totals.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}

/** 510 becomes "8h 30m". */
export function hoursText(minutes: number): string {
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
