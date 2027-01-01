// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, runAs, type Person } from "./database";

let db: PGlite;
let day: string;

interface Export {
  orders: Record<string, unknown>[];
  dishes: Record<string, unknown>[];
  payments: Record<string, unknown>[];
  shifts: unknown[];
}
const read = async (person: Person, from: string, to: string) => {
  const [row] = await runAs<{ result: Export }>(
    db,
    person,
    "select public.pos_export($1, $2, $3) as result",
    [BRUNCH, from, to],
  );
  return row!.result;
};

beforeAll(async () => {
  db = await createTestDatabase();
  const { rows } = await db.query<{ day: string }>("select public.manila_today()::text as day");
  day = rows[0]!.day;
  const order = randomUUID();
  await db.query(
    "insert into public.pos_orders (id, branch_id, order_type, table_no, status, created_by, paid_by, paid_at, payment_method, total, vat, discount, received) values ($1,$2,'dine_in','7','paid',$3,$3,now(),'cash',100,0,0,100)",
    [order, BRUNCH, people.cashier],
  );
  await db.exec("set session_replication_role = replica");
  await db.query(
    "insert into public.pos_payments (order_id, branch_id, method, amount, received) values ($1,$2,'cash',100,100)",
    [order, BRUNCH],
  );
  await db.exec("set session_replication_role = origin");
}, 60_000);

it("gives a manager the sales between two dates", async () => {
  const data = await read("manager", day, day);
  expect(data.orders).toMatchObject([{ tableNo: "7", total: 100, status: "paid" }]);
  expect(data.payments).toMatchObject([{ method: "cash", amount: 100 }]);
  expect(data.dishes).toEqual([]);
  expect(data.shifts).toEqual([]);
});

it("leaves out other days", async () => {
  const data = await read("manager", "2020-01-01", "2020-01-31");
  expect(data.orders).toEqual([]);
  expect(data.payments).toEqual([]);
});

it("refuses a cashier, a backward range and more than a year", async () => {
  await expect(read("cashier", day, day)).rejects.toThrow("not_allowed");
  await expect(read("manager", "2027-02-01", "2027-01-01")).rejects.toThrow("date_range");
  await expect(read("manager", "2025-01-01", "2027-01-01")).rejects.toThrow("date_range");
});
