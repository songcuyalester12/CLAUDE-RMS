// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, runAs, type Person } from "./database";

let db: PGlite;
const photo = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

async function call<T = null>(person: Person, name: string, ...args: unknown[]) {
  const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as result`;
  const [row] = await runAs<{ result: T }>(db, person, sql, args);
  return row!.result;
}

interface Punch {
  ok: boolean;
  error?: string;
}
const punch = (kind: string, pin = "1234", picture: string | null = photo) =>
  call<Punch>(
    "cashier",
    "clock_punch",
    randomUUID(),
    BRUNCH,
    people.kitchen,
    pin,
    kind,
    kind === "in" ? picture : null,
  );
const staff = async () => {
  const list = await call<{ employeeId: string; state: string; hasPin: boolean }[]>(
    "cashier",
    "clock_staff",
    BRUNCH,
  );
  return list.find((row) => row.employeeId === people.kitchen)!;
};
interface Report {
  events: { id: string; kind: string; at: string; hasPhoto: boolean; editReason: string | null }[];
  staff: { employeeId: string; startTime: string | null }[];
}
const report = async (person: Person = "manager") => {
  const { rows } = await db.query<{ day: string }>("select public.manila_today()::text as day");
  return call<Report>(person, "attendance_report", BRUNCH, rows[0]!.day, rows[0]!.day);
};

beforeAll(async () => {
  db = await createTestDatabase();
}, 60_000);

beforeEach(async () => {
  await db.exec("delete from public.attendance_events; delete from public.attendance_staff;");
  await call("manager", "set_attendance_staff", BRUNCH, people.kitchen, "08:00", "17:00", "1234");
});

it("records a day with a break, photographing only the time in", async () => {
  expect(await staff()).toMatchObject({ state: "out", hasPin: true });
  await expect(punch("in")).resolves.toMatchObject({ ok: true });
  expect((await staff()).state).toBe("in");
  await punch("break_out");
  expect((await staff()).state).toBe("break");
  await punch("break_in");
  await punch("out");
  const { events } = await report();
  expect(events.map((event) => [event.kind, event.hasPhoto])).toEqual([
    ["in", true],
    ["break_out", false],
    ["break_in", false],
    ["out", false],
  ]);
});

it("refuses steps out of order", async () => {
  await expect(punch("out")).resolves.toMatchObject({ ok: false, error: "clock_state" });
  await punch("in");
  await expect(punch("in")).resolves.toMatchObject({ ok: false, error: "clock_state" });
});

it("needs a photo to time in", async () => {
  await expect(punch("in", "1234", null)).resolves.toMatchObject({ error: "photo_required" });
  await expect(punch("in", "1234", "<svg/>")).resolves.toMatchObject({ error: "photo_required" });
});

it("locks a name after five wrong PINs", async () => {
  for (let i = 0; i < 5; i += 1) {
    await expect(punch("in", "0000")).resolves.toMatchObject({ ok: false, error: "pin_wrong" });
  }
  await expect(punch("in", "1234")).resolves.toMatchObject({ error: "pin_locked" });
  await call("manager", "set_attendance_staff", BRUNCH, people.kitchen, "08:00", "17:00", "5678");
  await expect(punch("in", "5678")).resolves.toMatchObject({ ok: true });
});

it("lets a new day start when someone forgot to time out", async () => {
  await punch("in");
  await db.exec("update public.attendance_events set at = at - interval '20 hours'");
  expect((await staff()).state).toBe("out");
  await expect(punch("in")).resolves.toMatchObject({ ok: true });
});

it("deletes photos older than 60 days", async () => {
  await punch("in");
  await db.exec("update public.attendance_events set at = at - interval '61 days'");
  await punch("in");
  const { rows } = await db.query<{ kept: number }>(
    "select count(photo)::int as kept from public.attendance_events",
  );
  expect(rows[0]!.kept).toBe(1);
});

it("lets a manager correct times with a reason and keeps the old time", async () => {
  await punch("in");
  const [event] = (await report()).events;
  await expect(call("manager", "attendance_fix", event!.id, event!.at, "")).rejects.toThrow(
    "reason_required",
  );
  await call("manager", "attendance_fix", event!.id, "2027-01-01T00:00:00Z", "Came at 8");
  const { rows } = await db.query<{ original: boolean }>(
    "select original_at is not null as original from public.attendance_events",
  );
  expect(rows[0]!.original).toBe(true);
  await call("manager", "attendance_remove", event!.id, "Tapped by mistake");
  expect((await report()).events).toEqual([]);
});

it("lets a manager add a forgotten time out, but not change their own", async () => {
  await punch("in");
  await call(
    "manager",
    "attendance_add",
    randomUUID(),
    BRUNCH,
    people.kitchen,
    "out",
    // A second later than the time in, whatever the two clocks round to.
    new Date(Date.now() + 1000).toISOString(),
    "Forgot",
  );
  expect((await staff()).state).toBe("out");
  await expect(
    call(
      "manager",
      "attendance_add",
      randomUUID(),
      BRUNCH,
      people.manager,
      "in",
      new Date().toISOString(),
      "Forgot",
    ),
  ).rejects.toThrow("own_record");
});

it("keeps PINs, reports and photos from cashiers and the kitchen", async () => {
  await expect(report("cashier")).rejects.toThrow("not_allowed");
  await expect(
    call("cashier", "set_attendance_staff", BRUNCH, people.kitchen, "08:00", "17:00", "9999"),
  ).rejects.toThrow("not_allowed");
  await expect(call("kitchen", "clock_staff", BRUNCH)).rejects.toThrow("not_allowed");
});

it("accepts only a four-digit PIN", async () => {
  await expect(
    call("manager", "set_attendance_staff", BRUNCH, people.kitchen, "08:00", "17:00", "12"),
  ).rejects.toThrow("pin_format");
});
