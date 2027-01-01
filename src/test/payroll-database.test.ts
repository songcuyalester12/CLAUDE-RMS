// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, runAs, type Person } from "./database";

let db: PGlite;
const MONDAY = "2020-01-06";

async function call<T = null>(person: Person, name: string, ...args: unknown[]) {
  const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as result`;
  const [row] = await runAs<{ result: T }>(db, person, sql, args);
  return row!.result;
}

interface Week {
  staff: { employeeId: string; rate: number | null; endTime: string | null }[];
  events: { kind: string }[];
  approvals: { earlyOut: boolean; overtime: boolean }[];
  holidays: { day: string; kind: string }[];
  settings: { overtimePct: number; nightPct: number };
  payslips: { id: string; net: number }[];
}
const week = (person: Person = "owner") => call<Week>(person, "payroll_week", BRUNCH, MONDAY);
const deductions = { cashAdvance: 100, sss: 50, philhealth: 0, pagibig: 0, other: 0 };
const pay = (id = randomUUID(), taken: object = deductions, start = MONDAY) =>
  call("owner", "pay_week", id, BRUNCH, people.kitchen, start, 560, 40, taken, { days: [] });
const addTap = (kind: string, time: string) =>
  call(
    "manager",
    "attendance_add",
    randomUUID(),
    BRUNCH,
    people.kitchen,
    kind,
    `${MONDAY}T${time}:00+08:00`,
    "Forgot",
  );

beforeAll(async () => {
  db = await createTestDatabase();
}, 60_000);

beforeEach(async () => {
  await db.exec(`delete from public.payroll_payslips; delete from public.attendance_approvals;
    delete from public.attendance_events; delete from public.attendance_staff;
    delete from public.payroll_rates; delete from public.payroll_holidays; delete from public.payroll_settings;`);
  await call("manager", "set_attendance_staff", BRUNCH, people.kitchen, "09:00", "18:00", "1234");
});

it("gives the owner the rate, schedule, taps and default percentages", async () => {
  await call("owner", "set_pay_rate", BRUNCH, people.kitchen, 70);
  await addTap("in", "09:00");
  const data = await week();
  expect(data.staff.find((s) => s.employeeId === people.kitchen)).toMatchObject({
    rate: 70,
    endTime: "18:00",
  });
  expect(data.events).toHaveLength(1);
  expect(data.settings).toMatchObject({ overtimePct: 125, nightPct: 10 });
});

it("keeps pay from managers and cashiers", async () => {
  await expect(week("manager")).rejects.toThrow("not_allowed");
  await expect(week("cashier")).rejects.toThrow("not_allowed");
  await expect(call("manager", "set_pay_rate", BRUNCH, people.kitchen, 99)).rejects.toThrow(
    "not_allowed",
  );
});

it("lets a manager approve early out and overtime, but not their own", async () => {
  await call("manager", "attendance_approve", BRUNCH, people.kitchen, MONDAY, true, false);
  await call("manager", "attendance_approve", BRUNCH, people.kitchen, MONDAY, true, true);
  expect((await week()).approvals).toMatchObject([{ earlyOut: true, overtime: true }]);
  await expect(
    call("manager", "attendance_approve", BRUNCH, people.manager, MONDAY, true, true),
  ).rejects.toThrow("own_record");
  await expect(
    call("cashier", "attendance_approve", BRUNCH, people.kitchen, MONDAY, true, true),
  ).rejects.toThrow("not_allowed");
});

it("saves holidays and percentages", async () => {
  await call("owner", "set_pay_holiday", BRUNCH, MONDAY, "regular");
  await call("owner", "set_pay_settings", BRUNCH, 130, 200, 150, 130, 0);
  const data = await week();
  expect(data.holidays).toMatchObject([{ day: MONDAY, kind: "regular" }]);
  expect(data.settings).toMatchObject({ overtimePct: 130, nightPct: 0 });
  await call("owner", "set_pay_holiday", BRUNCH, MONDAY, null);
  expect((await week()).holidays).toEqual([]);
});

it("pays a week once, with the total worked out from the parts", async () => {
  const id = randomUUID();
  await pay(id);
  await pay(id);
  expect((await week()).payslips).toMatchObject([{ id, net: 450 }]);
  await expect(pay()).rejects.toThrow("week_paid");
});

it("refuses a week that is not over, a bad start day and deductions above pay", async () => {
  await expect(pay(randomUUID(), deductions, "2099-01-05")).rejects.toThrow("week_not_over");
  await expect(pay(randomUUID(), deductions, "2020-01-07")).rejects.toThrow("week_start");
  await expect(pay(randomUUID(), { ...deductions, cashAdvance: 900 })).rejects.toThrow(
    "net_negative",
  );
  await expect(pay(randomUUID(), { ...deductions, sss: -5 })).rejects.toThrow("amount_invalid");
});

it("locks a paid week until the owner undoes it", async () => {
  await addTap("in", "09:00");
  const id = randomUUID();
  await pay(id);
  await expect(addTap("out", "18:00")).rejects.toThrow("week_paid");
  await expect(
    call("manager", "attendance_approve", BRUNCH, people.kitchen, MONDAY, true, false),
  ).rejects.toThrow("week_paid");
  await expect(call("owner", "void_payslip", id, "")).rejects.toThrow("reason_required");
  await call("owner", "void_payslip", id, "Wrong deduction");
  await addTap("out", "18:00");
  await pay();
  expect((await week()).payslips).toHaveLength(1);
});
