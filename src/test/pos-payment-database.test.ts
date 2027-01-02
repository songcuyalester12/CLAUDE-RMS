// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, RESTAURANT, runAs, type Person } from "./database";

let db: PGlite;

async function call<T = null>(person: Person, name: string, ...args: unknown[]) {
  const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as result`;
  const values = args.map((arg) =>
    typeof arg === "object" && arg !== null && !(Array.isArray(arg) && typeof arg[0] === "string")
      ? JSON.stringify(arg)
      : arg,
  );
  const [row] = await runAs<{ result: T }>(db, person, sql, values);
  return row!.result;
}

let meal: string;

beforeAll(async () => {
  db = await createTestDatabase();
  const category = randomUUID();
  await call("owner", "save_menu_category", category, RESTAURANT, "Meals", true);
  const item = randomUUID();
  meal = randomUUID();
  await call(
    "owner",
    "save_menu_item",
    item,
    {
      restaurant_id: RESTAURANT,
      kind: "dish",
      category_id: category,
      name: "Adobo",
      dine_in: true,
      takeout: true,
    },
    [{ id: meal, name: "Regular" }],
    [{ branch_id: BRUNCH, status: "active" }],
    "{}",
    [],
  );
  await call("owner", "request_menu_prices", randomUUID(), item, BRUNCH, "New price", [
    { size_id: meal, price: 100, regular_price: null },
  ]);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    set session_replication_role = replica;
    delete from public.pos_payments; delete from public.pos_cancellations; delete from public.pos_warnings;
    delete from public.pos_order_lines; delete from public.pos_orders; delete from public.pos_settings;
    delete from public.pos_cash_outs; delete from public.pos_shifts;
    set session_replication_role = origin;
  `);
  // Payments are only taken while a shift is open.
  await runAs(db, "cashier", "select public.open_pos_shift($1, $2, 0)", [randomUUID(), BRUNCH]);
});

async function order(servings: number, type = "dine_in") {
  const id = randomUUID();
  const lines = Array.from({ length: servings }, () => ({ id: randomUUID(), size_id: meal }));
  await call("cashier", "save_pos_order", id, BRUNCH, type, "4", lines, "{}");
  return { id, lines: lines.map((line) => line.id) };
}

interface Quote {
  total: number;
  service: number;
  discount: number;
  lines: { id: string; amount: number; applied: string }[];
}
const quote = (id: string, cards: unknown[] = []) =>
  call<Quote>("cashier", "quote_pos_order", id, cards);
const pay = (id: string, parts: unknown[], expected: number, cards: unknown[] = []) =>
  call<{ total: number; change: number }>(
    "cashier",
    "pay_pos_order_parts",
    id,
    JSON.stringify(parts),
    cards,
    expected,
  );
const cash = (amount: number, received = amount) => ({ method: "cash", amount, received });
const other = (method: string, amount: number, reference = "REF-1") => ({
  method,
  amount,
  reference,
});
const view = (id: string) =>
  call<{
    status: string;
    total: number | null;
    serviceCharge: number;
    method: string | null;
    refund: number;
    payments: { method: string; amount: number }[];
    lines: { id: string }[];
  }>("cashier", "get_pos_order", id);
const discount = (id: string, pct: number, reason = "Regular customer", who: Person = "manager") =>
  call(who, "set_pos_discount", id, pct, reason);
const service = (pct: number, who: Person = "manager") =>
  call(who, "set_pos_service_charge", BRUNCH, pct);
const split = (id: string, lines: string[], to = randomUUID()) =>
  call<string>("cashier", "split_pos_order", id, to, `{${lines.join(",")}}`).then(() => to);

describe("paying in parts", () => {
  it("takes part cash and part GCash and gives change on the cash", async () => {
    const { id } = await order(2);
    const result = await pay(id, [cash(50, 100), other("gcash", 150)], 200);
    expect(result).toMatchObject({ total: 200, change: 50 });
    const paid = await view(id);
    expect(paid.method).toBe("mixed");
    expect(paid.payments).toEqual([
      expect.objectContaining({ method: "cash", amount: 50 }),
      expect.objectContaining({ method: "gcash", amount: 150 }),
    ]);
  });

  it.each(["maya", "qrph", "card"])("records %s with its reference", async (method) => {
    const { id } = await order(1);
    await pay(id, [other(method, 100)], 100);
    expect((await view(id)).method).toBe(method);
  });

  it("refuses parts that do not add up, a missing reference and short cash", async () => {
    const { id } = await order(2);
    await expect(pay(id, [cash(100)], 200)).rejects.toThrow("parts_mismatch");
    await expect(pay(id, [other("card", 200, "")], 200)).rejects.toThrow("reference_required");
    await expect(pay(id, [cash(200, 150)], 200)).rejects.toThrow("cash_short");
    await expect(pay(id, [other("cheque", 200)], 200)).rejects.toThrow("method_unavailable");
    await expect(pay(id, [cash(250), cash(-50)], 200)).rejects.toThrow("parts_mismatch");
    expect((await view(id)).status).toBe("open");
  });

  it("shows the manager today's money by method", async () => {
    const { id } = await order(2);
    await pay(id, [cash(50), other("maya", 150)], 200);
    const overview = await call<{ paid: { cash: number; maya: number; gcash: number } }>(
      "manager",
      "pos_manager_overview",
      BRUNCH,
    );
    expect(overview.paid).toMatchObject({ cash: 50, maya: 150, gcash: 0 });
  });
});

describe("manager discount", () => {
  it("is set only by a manager, with a reason", async () => {
    const { id } = await order(1);
    await expect(discount(id, 10, "ok", "cashier")).rejects.toThrow("not_allowed");
    await expect(discount(id, 10, " ")).rejects.toThrow("reason_required");
    await expect(discount(id, 120)).rejects.toThrow("discount_range");
    await discount(id, 10);
    expect(await quote(id)).toMatchObject({ total: 90, discount: 10 });
    await discount(id, 0, "");
    expect(await quote(id)).toMatchObject({ total: 100, discount: 0 });
  });

  it("is never added on top of the senior discount", async () => {
    const { id, lines } = await order(2);
    await discount(id, 10);
    const result = await quote(id, [
      { name: "Lola Cruz", id_number: "SC-1", kind: "senior", line_ids: [lines[0]] },
    ]);
    expect(result.lines.map((line) => [line.amount, line.applied])).toEqual([
      [80, "statutory"],
      [90, "manager"],
    ]);
  });

  it("can make an order complimentary", async () => {
    const { id } = await order(1);
    await discount(id, 100, "Staff birthday");
    await pay(id, [cash(0)], 0);
    expect((await view(id)).status).toBe("paid");
  });
});

describe("service charge", () => {
  it("is off until set, and only for dine-in", async () => {
    expect((await quote((await order(1)).id)).total).toBe(100);
    await expect(service(10, "cashier")).rejects.toThrow("not_allowed");
    await service(10);
    expect(await quote((await order(1)).id)).toMatchObject({ total: 110, service: 10 });
    expect(await quote((await order(1, "takeout")).id)).toMatchObject({ total: 100, service: 0 });
  });

  it("is returned in proportion when a paid dish is refunded", async () => {
    await service(10);
    const { id, lines } = await order(2);
    await pay(id, [cash(220)], 220);
    const request = randomUUID();
    await call("cashier", "request_pos_cancel", request, id, `{${lines[0]}}`, "Wrong dish");
    await call("manager", "review_pos_cancel", request, true, true, "");
    expect((await view(id)).refund).toBe(110);
  });
});

describe("splitting the bill by dish", () => {
  it("moves the chosen dishes to a new order that is paid on its own", async () => {
    const { id, lines } = await order(3);
    await call("cashier", "send_pos_order", id);
    const to = await split(id, [lines[0]!]);
    await split(id, [lines[0]!], to); // the same press twice
    expect((await view(id)).lines).toHaveLength(2);
    expect((await view(to)).lines.map((line) => line.id)).toEqual([lines[0]]);
    await pay(to, [cash(100)], 100);
    await pay(id, [cash(200)], 200);
  });

  it("keeps at least one dish behind and refuses paid orders", async () => {
    const { id, lines } = await order(2);
    await expect(split(id, lines)).rejects.toThrow("split_all");
    await expect(split(id, [randomUUID()])).rejects.toThrow("not_found");
    await pay(id, [cash(200)], 200);
    await expect(split(id, [lines[0]!])).rejects.toThrow("order_closed");
  });
});

describe("ways of paying set by the owner", () => {
  interface Way {
    method: string;
    label: string;
    enabled: boolean;
  }
  const ways = () => call<Way[]>("cashier", "pos_payment_methods", BRUNCH);
  const saveWays = (list: Way[], who: Person = "owner") =>
    call(who, "save_pos_payment_methods", BRUNCH, list);
  const usual = [
    { method: "cash", label: "Cash", enabled: true },
    { method: "gcash", label: "GCash", enabled: true },
    { method: "maya", label: "Maya", enabled: true },
    { method: "qrph", label: "QR Ph", enabled: true },
    { method: "card", label: "Card", enabled: true },
  ];
  const grab = { method: "custom1", label: "GrabPay", enabled: true };

  beforeEach(async () => {
    await db.exec("delete from public.pos_payment_methods; delete from public.pos_day_checks;");
  });

  it("starts with the usual five", async () => {
    expect(await ways()).toEqual(usual);
  });

  it("keeps the owner's names and order, and an added one", async () => {
    const rest = usual.filter((way) => way.method !== "gcash");
    await saveWays([grab, { method: "gcash", label: "G-Cash", enabled: true }, ...rest]);
    const saved = await ways();
    expect(saved.slice(0, 2)).toEqual([grab, { method: "gcash", label: "G-Cash", enabled: true }]);
    expect(saved.map((way) => way.method)).toEqual([
      "custom1",
      "gcash",
      "cash",
      "maya",
      "qrph",
      "card",
    ]);
  });

  it("is for the owner only, and cash stays on", async () => {
    await expect(saveWays(usual, "manager")).rejects.toThrow("not_allowed");
    await saveWays([{ method: "cash", label: "Pera", enabled: false }]);
    expect((await ways())[0]).toEqual({ method: "cash", label: "Cash", enabled: true });
  });

  it("takes an added way of paying and shows it in the reports", async () => {
    await saveWays([...usual, grab]);
    const { id } = await order(1);
    await pay(id, [other("custom1", 100)], 100);
    expect((await view(id)).method).toBe("custom1");
    const today = (await db.query<{ d: string }>("select public.manila_today()::text as d"))
      .rows[0]!.d;
    const report = await call<Record<string, number>>("manager", "pos_daily_report", BRUNCH, today);
    expect(report["custom1"]).toBe(100);
    const range = await call<Record<string, number>>(
      "manager",
      "pos_sales_report",
      BRUNCH,
      today,
      today,
    );
    expect(range["custom1"]).toBe(100);
    const check = await call<{ lines: { method: string; expected: number }[] }>(
      "manager",
      "pos_day_check",
      BRUNCH,
      today,
    );
    expect(check.lines).toContainEqual(
      expect.objectContaining({ method: "custom1", expected: 100 }),
    );
  });

  it("refuses one that is off or was never added", async () => {
    await saveWays(usual.map((way) => (way.method === "maya" ? { ...way, enabled: false } : way)));
    const { id } = await order(1);
    await expect(pay(id, [other("maya", 100)], 100)).rejects.toThrow("method_unavailable");
    await expect(pay(id, [other("custom2", 100)], 100)).rejects.toThrow("method_unavailable");
  });
});

it("records what a cashier's cash out was for", async () => {
  const [shift] = await runAs<{ id: string }>(
    db,
    "cashier",
    "select public.pos_open_shift_id($1) as id",
    [BRUNCH],
  ).catch(async () => (await db.query<{ id: string }>("select id from public.pos_shifts")).rows);
  const { id } = await order(1);
  await pay(id, [cash(100)], 100);
  await call(
    "cashier",
    "add_pos_cash_out",
    randomUUID(),
    shift!.id,
    40,
    "Ice and bags",
    "supplies",
  );
  const today = (await db.query<{ d: string }>("select public.manila_today()::text as d")).rows[0]!
    .d;
  const list = await call<{ drawer: { category: string; amount: number }[] }>(
    "manager",
    "list_expenses",
    BRUNCH,
    today,
    today,
  );
  expect(list.drawer).toMatchObject([{ category: "supplies", amount: 40 }]);
  await expect(
    call("cashier", "add_pos_cash_out", randomUUID(), shift!.id, 1, "Something", "party"),
  ).rejects.toThrow();
});
