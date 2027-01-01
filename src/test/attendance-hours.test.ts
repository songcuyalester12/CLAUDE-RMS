import { describe, expect, it } from "vitest";

import { summarise, type ClockEvent } from "@/features/attendance/hours";

const ana = { employeeId: "a", name: "Ana", startTime: "08:00", hasPin: true };
let next = 0;
/** A time in Manila on 2027-01-<day>. */
const event = (day: number, time: string, kind: ClockEvent["kind"]): ClockEvent => ({
  id: String((next += 1)),
  employeeId: "a",
  name: "Ana",
  kind,
  at: new Date(`2027-01-0${day}T${time}:00+08:00`).toISOString(),
  hasPhoto: false,
  editReason: null,
});

describe("hours worked", () => {
  it("takes the break off", () => {
    const { days, totals } = summarise(
      [ana],
      [
        event(1, "08:00", "in"),
        event(1, "12:00", "break_out"),
        event(1, "13:00", "break_in"),
        event(1, "17:30", "out"),
      ],
      "2027-01-01",
      "2027-01-01",
    );
    expect(days).toMatchObject([
      { day: "2027-01-01", breakMinutes: 60, workMinutes: 510, lateMinutes: 0 },
    ]);
    expect(totals).toMatchObject([
      { name: "Ana", days: 1, workMinutes: 510, lates: 0, incomplete: 0 },
    ]);
  });

  it("marks late only after five minutes", () => {
    const onTime = [event(1, "08:05", "in"), event(1, "09:00", "out")];
    const late = [event(2, "08:06", "in"), event(2, "09:00", "out")];
    const { days } = summarise([ana], [...onTime, ...late], "2027-01-01", "2027-01-02");
    expect(days.map((d) => d.lateMinutes)).toEqual([0, 6]);
  });

  it("keeps a night shift on the day it started", () => {
    const { days } = summarise(
      [{ ...ana, startTime: "18:00" }],
      [event(1, "18:00", "in"), event(2, "02:00", "out")],
      "2027-01-01",
      "2027-01-01",
    );
    expect(days).toMatchObject([{ day: "2027-01-01", workMinutes: 480 }]);
  });

  it("counts nothing for a day with no time out, and says so", () => {
    const { days, totals } = summarise(
      [ana],
      [event(1, "08:00", "in"), event(2, "08:00", "in"), event(2, "10:00", "out")],
      "2027-01-01",
      "2027-01-02",
    );
    expect(days.map((d) => d.workMinutes)).toEqual([null, 120]);
    expect(totals).toMatchObject([{ days: 2, workMinutes: 120, incomplete: 1 }]);
  });
});
