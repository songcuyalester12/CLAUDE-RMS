// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, RESTAURANT, runAs, type Person } from "./database";

let db: PGlite;

interface Row {
  branchId?: string;
  day?: string;
  kind?: string;
  detail?: string;
  expenses?: unknown;
}
interface Result {
  records: Row[];
  topItems: Row[];
  pending: Row[];
  alerts: Row[];
  payrollHidden: boolean;
}

async function load(person: Person, from = "2026-01-01", to = "2026-12-31") {
  const [row] = await runAs<{ result: Result }>(
    db,
    person,
    "select public.dashboard_data($1::date, $2::date, $1::date, $2::date) as result",
    [from, to],
  );
  return row!.result;
}

const day = async (person: Person = "owner") =>
  (await load(person)).records.find((row) => row.branchId === BRUNCH && row.day === "2026-03-10")!;

beforeAll(async () => {
  db = await createTestDatabase();
  const category = randomUUID();
  const item = randomUUID();
  const size = randomUUID();
  await db.query(
    "insert into public.menu_categories (id, restaurant_id, name) values ($1,$2,'Drinks')",
    [category, RESTAURANT],
  );
  await db.query(
    "insert into public.menu_items (id, restaurant_id, category_id, kind, name, code, dine_in, takeout) values ($1,$2,$3,'dish','Halo-halo','MI-1',true,true)",
    [item, RESTAURANT, category],
  );
  await db.query(
    "insert into public.menu_item_sizes (id, menu_item_id, name, position) values ($1,$2,'Regular',0)",
    [size, item],
  );

  const ingredient = randomUUID();
  const location = randomUUID();
  await db.query(
    "insert into public.storage_locations (id, branch_id, name) values ($1,$2,'Dry store')",
    [location, BRUNCH],
  );
  await db.query(
    "insert into public.ingredients (id, restaurant_id, code, name, category, base_unit, purchase_unit, units_per_purchase) values ($1,$2,'IN-1','Pork','meat','kg','kg',1)",
    [ingredient, RESTAURANT],
  );
  await db.query(
    "insert into public.ingredient_branches (ingredient_id, branch_id, minimum_stock) values ($1,$2,5)",
    [ingredient, BRUNCH],
  );
  const move = (key: string, type: string, quantity: number, cost: number | null) =>
    db.query(
      "select public.post_stock_movement($1,$2::public.stock_movement_type,$3,$4,$5,$6,'kg',$7,'test',$8,null)",
      [key, type, BRUNCH, location, ingredient, quantity, cost, people.owner],
    );
  await move("open", "opening_balance", 10, 100);
  await move("used", "consumption", -6, null);
  await move("spoiled", "wastage", -1, null);
  await db.exec("set session_replication_role = replica");
  await db.query(
    "update public.stock_movements set occurred_at = '2026-03-10 12:00+08' where source_key <> 'open'",
  );

  const sale = async (status: string, total: number, vat: number, discount: number) => {
    const id = randomUUID();
    await db.query(
      `insert into public.pos_orders (id, branch_id, order_type, status, created_by, paid_by, paid_at, total, vat, discount)
       values ($1,$2,'takeout',$3,$4,$4,'2026-03-10 13:00+08',$5,$6,$7)`,
      [id, BRUNCH, status, people.cashier, total, vat, discount],
    );
    await db.query(
      "insert into public.pos_order_lines (id, order_id, branch_id, size_id, price, amount, is_combo) values ($1,$2,$3,$4,$5,$5,false)",
      [randomUUID(), id, BRUNCH, size, total],
    );
    return id;
  };
  await sale("paid", 1120, 120, 80);
  const refunded = await sale("cancelled", 560, 60, 0);
  await db.query(
    `insert into public.pos_cancellations (id, order_id, branch_id, line_ids, reason, status, requested_by, reviewed_by, reviewed_at, refund_amount)
     values ($1,$2,$3,'{}','wrong order','approved',$4,$4,'2026-03-10 14:00+08',560)`,
    [randomUUID(), refunded, BRUNCH, people.manager],
  );
  await db.query(
    `insert into public.pos_shifts (id, branch_id, opened_by, opened_at, opening_cash, closed_by, closed_at, expected_cash, counted_cash)
     values ($1,$2,$3,'2026-03-10 08:00+08',500,$3,'2026-03-10 22:00+08',1000,950)`,
    [randomUUID(), BRUNCH, people.cashier],
  );
  const expense = (category: string, amount: number, cancelled = false) =>
    db.query(
      `insert into public.expenses (id, branch_id, spent_on, category, amount, method, note, created_by, cancelled_at)
       values ($1,$2,'2026-03-10',$3,$4,'cash','test note',$5,${cancelled ? "now()" : "null"})`,
      [randomUUID(), BRUNCH, category, amount, people.manager],
    );
  await expense("electricity", 300);
  await expense("water", 100);
  await expense("rent", 1000);
  await expense("rent", 9999, true);
  await db.query(
    `insert into public.payroll_payslips (id, employee_id, branch_id, week_start, gross, additions, deductions, net, details, paid_by, paid_at)
     values ($1,$2,$3,'2026-03-02',700,50,'[]',750,'{}',$4,'2026-03-10 18:00+08')`,
    [randomUUID(), people.cashier, BRUNCH, people.owner],
  );
  await db.exec("set session_replication_role = origin");
}, 60_000);

it("totals a day from the real sales, stock, shift and expense records", async () => {
  expect(await day()).toMatchObject({
    grossSales: 1760,
    discounts: 80,
    refunds: 560,
    taxes: 120,
    expenses: {
      ingredients: 700,
      payroll: 750,
      rent: 1000,
      utilities: 400,
      supplies: 0,
      other: 0,
    },
    wastageCost: 100,
    cashShortage: 50,
    cancelledCount: 1,
    voidedCount: 0,
  });
});

it("lists best sellers without cancelled orders, and alerts for low stock and short cash", async () => {
  const data = await load("owner");
  expect(data.topItems).toEqual([
    { branchId: BRUNCH, name: "Halo-halo", quantity: 1, sales: 1120 },
  ]);
  const kinds = data.alerts.map((alert) => alert.kind);
  expect(kinds).toContain("Low stock");
  expect(data.alerts.find((alert) => alert.kind === "Low stock")!.detail).toContain("Pork");
});

it("keeps staff pay from a manager, and everything from a cashier", async () => {
  expect((await day("manager")).expenses).toMatchObject({ payroll: 0, rent: 1000 });
  expect((await load("manager")).payrollHidden).toBe(true);
  expect((await load("owner")).payrollHidden).toBe(false);
  await expect(load("cashier")).rejects.toThrow("not_allowed");
});

it("shows a manager only their own branch", async () => {
  expect((await load("otherManager")).records).toEqual([]);
});

it("counts units and sales per item and cashier for the items sold box", async () => {
  const rows = async (person: Person, from = "2026-03-10", to = "2026-03-10") => {
    const [row] = await runAs<{ result: unknown[] }>(
      db,
      person,
      "select public.items_sold($1::date, $2::date) as result",
      [from, to],
    );
    return row!.result;
  };
  // The cancelled sale is left out.
  expect(await rows("manager")).toEqual([
    {
      branchId: BRUNCH,
      cashierId: people.cashier,
      cashier: expect.any(String),
      category: "Drinks",
      item: "Halo-halo",
      quantity: 1,
      sales: 1120,
    },
  ]);
  expect(await rows("owner", "2026-03-11", "2026-03-11")).toEqual([]);
  expect(await rows("otherManager")).toEqual([]);
  await expect(rows("cashier")).rejects.toThrow("not_allowed");
  await expect(rows("owner", "2026-01-01", "2026-03-10")).rejects.toThrow("date_range");
});

it("gives today's orders, hours, recent orders and open register", async () => {
  interface Today {
    today: { branchId: string; orders: number; sales: number }[];
    hours: { hour: number; sales: number }[];
    recent: { status: string; total: number; count: number }[];
    openShifts: unknown[];
    methods: { period: string; method: string; amount: number }[];
  }
  const load = async (person: Person) => {
    const [row] = await runAs<{ result: Today }>(
      db,
      person,
      "select public.dashboard_today() as result",
    );
    return row!.result;
  };
  await db.exec("set session_replication_role = replica");
  await db.query(
    "update public.pos_orders set paid_at = date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila' where status = 'paid'",
  );
  await db.exec("set session_replication_role = origin");
  const data = await load("owner");
  expect(data.today).toEqual([{ branchId: BRUNCH, orders: 1, sales: 1120 }]);
  expect(data.hours).toEqual([{ branchId: BRUNCH, hour: 0, sales: 1120 }]);
  expect(data.recent[0]).toMatchObject({ status: "paid", total: 1120, count: 1 });
  expect(data.openShifts).toEqual([]);
  // Split by how it was paid. Money given back comes out of the cash.
  const [paid] = (
    await db.query<{ id: string }>("select id from public.pos_orders where status = 'paid'")
  ).rows;
  // No shift is open in this test, so the shift rule is switched off for the made-up payment.
  await db.exec("set session_replication_role = replica");
  await db.query(
    "insert into public.pos_payments (order_id, branch_id, method, amount) values ($1,$2,'gcash',700), ($1,$2,'cash',420)",
    [paid!.id, BRUNCH],
  );
  await db.query("update public.pos_orders set refund_amount = 20 where id = $1", [paid!.id]);
  await db.exec("set session_replication_role = origin");
  const split = (await load("owner")).methods;
  for (const period of ["today", "month"]) {
    expect(split.filter((row) => row.period === period)).toEqual([
      { branchId: BRUNCH, period, method: "cash", amount: 400 },
      { branchId: BRUNCH, period, method: "gcash", amount: 700 },
    ]);
  }
  expect((await load("otherManager")).recent).toEqual([]);
  await expect(load("cashier")).rejects.toThrow("not_allowed");
});
