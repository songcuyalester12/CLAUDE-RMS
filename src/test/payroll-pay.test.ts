import { describe, expect, it } from "vitest";

import { computeWeek, defaultSettings, type WeekInput } from "@/features/payroll/pay";
import type { ClockEvent } from "@/features/attendance/hours";

let next = 0;
/** A time in Manila. January 4, 2027 is a Monday. */
const tap = (day: number, time: string, kind: ClockEvent["kind"]): ClockEvent => ({
  id: String((next += 1)),
  employeeId: "a",
  name: "Ana",
  kind,
  at: new Date(`2027-01-${String(day).padStart(2, "0")}T${time}:00+08:00`).toISOString(),
  hasPhoto: false,
  editReason: null,
});

const person = { employeeId: "a", name: "Ana", startTime: "09:00", endTime: "18:00", rate: 70 };
const week = (events: ClockEvent[], more: Partial<WeekInput> = {}) =>
  computeWeek({
    weekStart: "2027-01-04",
    staff: [person],
    events,
    approvals: [],
    holidays: [],
    settings: defaultSettings,
    ...more,
  })[0]!;
const fullDay = (day = 4, from = "09:00", to = "18:00") => [
  tap(day, from, "in"),
  tap(day, "12:00", "break_out"),
  tap(day, "13:00", "break_in"),
  tap(day, to, "out"),
];
const approval = (earlyOut: boolean, overtime: boolean) => [
  { employeeId: "a", day: "2027-01-04", earlyOut, overtime },
];

describe("weekly pay", () => {
  it("pays the scheduled hours without the break", () => {
    const pay = week(fullDay());
    expect(pay).toMatchObject({ gross: 560, problems: 0 });
    expect(pay.days[0]).toMatchObject({ regularMinutes: 480, lateMinutes: 0, underMinutes: 0 });
  });

  it("does not pay for arriving early, and forgives five minutes", () => {
    expect(week(fullDay(4, "08:30")).gross).toBe(560);
    expect(week(fullDay(4, "09:05")).gross).toBe(560);
    const late = week(fullDay(4, "09:06"));
    expect(late.days[0]).toMatchObject({ lateMinutes: 6, regularMinutes: 474 });
    expect(late.gross).toBe(553);
  });

  it("counts early out as under time unless approved", () => {
    const events = fullDay(4, "09:00", "16:00");
    const refused = week(events);
    expect(refused.days[0]).toMatchObject({ underMinutes: 120, regularMinutes: 360 });
    expect(refused.gross).toBe(420);
    const approved = week(events, { approvals: approval(true, false) });
    expect(approved.days[0]).toMatchObject({ underMinutes: 0, regularMinutes: 480 });
    expect(approved.gross).toBe(560);
  });

  it("pays overtime at 125% only when approved", () => {
    const events = fullDay(4, "09:00", "20:00");
    expect(week(events).gross).toBe(560);
    expect(week(events).days[0]).toMatchObject({ overtimeMinutes: 120, paidOvertimeMinutes: 0 });
    expect(week(events, { approvals: approval(false, true) }).gross).toBe(735);
  });

  it("pays holidays and night hours by the settings", () => {
    const holiday = (kind: "regular" | "special") => [{ day: "2027-01-04", kind }];
    expect(week(fullDay(), { holidays: holiday("regular") }).gross).toBe(1120);
    expect(week(fullDay(), { holidays: holiday("special") }).gross).toBe(728);
    // 200% x 130% for two approved overtime hours: 1120 + 364.
    expect(
      week(fullDay(4, "09:00", "20:00"), {
        holidays: holiday("regular"),
        approvals: approval(false, true),
      }).gross,
    ).toBe(1484);
    const night = week([tap(4, "18:00", "in"), tap(5, "02:00", "out")], {
      staff: [{ ...person, startTime: "18:00", endTime: "02:00" }],
    });
    // 8 hours, 4 of them after 10 PM: 560 + 28.
    expect(night.days[0]).toMatchObject({ day: "2027-01-04", nightMinutes: 240 });
    expect(night.gross).toBe(588);
  });

  it("treats a time out and back in as a break", () => {
    const pay = week([
      tap(4, "09:00", "in"),
      tap(4, "12:00", "out"),
      tap(4, "13:00", "in"),
      tap(4, "18:00", "out"),
    ]);
    expect(pay.days).toHaveLength(1);
    expect(pay.gross).toBe(560);
  });

  it("flags a missing time out and pays nothing for that day", () => {
    const pay = week([tap(4, "09:00", "in"), ...fullDay(5)]);
    expect(pay.problems).toBe(1);
    expect(pay.days[0]).toMatchObject({ missing: true, total: 0 });
    expect(pay.gross).toBe(560);
  });

  it("pays time worked when there is no schedule, and leaves out other weeks", () => {
    const pay = week([...fullDay(4, "10:00", "15:00"), ...fullDay(11)], {
      staff: [{ ...person, startTime: null, endTime: null }],
    });
    expect(pay.days).toHaveLength(1);
    expect(pay).toMatchObject({ gross: 280, noSchedule: true });
  });

  it("does not count time nobody was there as overtime", () => {
    const pay = week([tap(4, "19:00", "in"), tap(4, "21:00", "out")], {
      approvals: approval(false, true),
    });
    expect(pay.days[0]).toMatchObject({ overtimeMinutes: 120, lateMinutes: 540 });
    expect(pay.gross).toBe(175);
  });
});
