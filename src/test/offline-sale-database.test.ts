// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { priceSale } from "@/features/pos/offline-price";
import { BRUNCH, createTestDatabase, people, RESTAURANT, runAs, type Person } from "./database";

/** A sale taken without internet is recorded later, exactly as the customer paid it. */
let db: PGlite;
let size: string;
let pork: string;

async function call<T = null>(person: Person, name: string, ...args: unknown[]) {
  const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as result`;
  const [row] = await runAs<{ result: T }>(db, person, sql, args);
  return row!.result;
}
const one = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0]!;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.query(
    "update public.restaurant_settings set tax_registration = 'vat', vat_rate_pct = 12 where restaurant_id = $1",
    [RESTAURANT],
  );
  await db.query(
    "insert into public.pos_settings (branch_id, service_charge_pct) values ($1, 10)",
    [BRUNCH],
  );
  const freezer = (
    await one<{ id: string }>(
      "select id from public.storage_locations where branch_id = $1 and name = 'Freezer'",
      [BRUNCH],
    )
  ).id;
  pork = randomUUID();
  await call("owner", "save_ingredient", pork, RESTAURANT, "Pork", "rice", "kg", "kg", 1, [
    { branch_id: BRUNCH, minimum_stock: 0, storage_location_id: freezer },
  ]);
  await call(
    "owner",
    "submit_stock_request",
    randomUUID(),
    "opening_balance",
    BRUNCH,
    freezer,
    pork,
    1,
    "kg",
    50,
    "Opening stock",
  );
  const category = randomUUID();
  await call("owner", "save_menu_category", category, RESTAURANT, "Mains", true);
  const item = randomUUID();
  size = randomUUID();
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
    [{ id: size, name: "Regular" }],
    [{ branch_id: BRUNCH, status: "active" }],
    "{}",
    [],
  );
  await call("owner", "request_menu_prices", randomUUID(), item, BRUNCH, "New price", [
    { size_id: size, price: 112, regular_price: null },
  ]);
  // One serving takes 0.6 kg, so the 1 kg in stock is short for two.
  await call(
    "owner",
    "save_recipe",
    randomUUID(),
    randomUUID(),
    {
      restaurant_id: RESTAURANT,
      name: "Standard",
      change_note: "Test",
      kind: "menu",
      menu_item_id: item,
      servings: 1,
      serving_size: 1,
      serving_unit: "pcs",
      sizes: { [size]: 1 },
    },
    [{ ingredient_id: pork, quantity: 0.6, unit: "kg", is_packaging: false }],
    true,
  );
});

interface Line {
  id: string;
  size_id: string;
  price: number;
  regular_price: number | null;
  amount: number;
  vat: number;
  applied: "none" | "promo" | "statutory";
  cardholder: { name: string; id_number: string; kind: string } | null;
  note: string | null;
  parent_id: string | null;
  picks: unknown[];
}
const line = (over: Partial<Line> = {}): Line => ({
  id: randomUUID(),
  size_id: size,
  price: 112,
  regular_price: null,
  amount: 112,
  vat: 12,
  applied: "none",
  cardholder: null,
  note: null,
  parent_id: null,
  picks: [],
  ...over,
});
function sale(over: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    branchId: BRUNCH,
    ref: "OFF-001",
    at: new Date(Date.now() - 600_000).toISOString(),
    orderType: "takeout",
    tableNo: "",
    note: "no onions",
    lines: [line()],
    service: 0,
    method: "cash",
    received: 200,
    reference: null,
    ...over,
  };
}
const upload = (s: unknown, person: Person = "cashier") =>
  call<{ reference: string }>(person, "upload_offline_sale", JSON.stringify(s));

beforeEach(async () => {
  await db.query(
    "update public.pos_shifts set closed_by = $1, closed_at = now(), expected_cash = 0, counted_cash = 0 where closed_at is null",
    [people.cashier],
  );
  await call("cashier", "open_pos_shift", randomUUID(), BRUNCH, 500);
});

describe("upload_offline_sale", () => {
  it("records a paid sale with its time, offline number and cash in the shift", async () => {
    const s = sale();
    const { reference } = await upload(s);
    expect(reference).toMatch(/^OR-\d{6}$/);
    const order = await one<Record<string, unknown>>(
      "select status, total::float as total, received::float as received, offline_ref, note, paid_at from public.pos_orders where id = $1",
      [s.id],
    );
    expect(order).toMatchObject({
      status: "paid",
      total: 112,
      received: 200,
      offline_ref: "OFF-001",
      note: "no onions",
    });
    expect(new Date(order["paid_at"] as string).toISOString()).toBe(s.at);
    const paid = await one<{ shift_id: string | null; amount: number }>(
      "select shift_id, amount::float as amount from public.pos_payments where order_id = $1",
      [s.id],
    );
    expect(paid.amount).toBe(112);
    expect(paid.shift_id).not.toBeNull();
  });

  it("does not show on the Kitchen Screen, because the slip was already printed", async () => {
    const s = sale({ orderType: "takeout" });
    await upload(s);
    const board = await call<{ tickets: { orderId: string }[]; recent: unknown[] }>(
      "kitchen",
      "kitchen_board",
      BRUNCH,
    );
    expect(board.tickets.map((t) => t.orderId)).not.toContain(s.id);
    expect(board.recent).toHaveLength(0);
  });

  it("is recorded once when sent twice", async () => {
    const s = sale();
    const first = await upload(s);
    const second = await upload(s);
    expect(second.reference).toBe(first.reference);
    const count = await one<{ n: number }>(
      "select count(*)::int as n from public.pos_payments where order_id = $1",
      [s.id],
    );
    expect(count.n).toBe(1);
  });

  it("keeps what the customer paid and warns the manager when the price has changed", async () => {
    const s = sale({ lines: [line({ price: 100, amount: 100, vat: 10.71 })] });
    await upload(s);
    const row = await one<{ total: number }>(
      "select total::float as total from public.pos_orders where id = $1",
      [s.id],
    );
    expect(row.total).toBe(100);
    const warned = await one<{ n: number }>(
      "select count(*)::int as n from public.pos_warnings where order_id = $1 and kind = 'offline_price'",
      [s.id],
    );
    expect(warned.n).toBe(1);
  });

  it("does not warn when the prices and amounts are right", async () => {
    // Senior price of 112 with VAT 12%: 112 / 1.12 * 0.8 = 80, then 10% service.
    const s = sale({
      orderType: "dine_in",
      tableNo: "4",
      service: 8,
      received: 100,
      lines: [
        line({
          amount: 80,
          vat: 0,
          applied: "statutory",
          cardholder: { name: "Ana Cruz", id_number: "SC-123", kind: "senior" },
        }),
      ],
    });
    await upload(s);
    const row = await one<{ total: number; discount: number }>(
      "select total::float as total, discount::float as discount from public.pos_orders where id = $1",
      [s.id],
    );
    expect(row).toEqual({ total: 88, discount: 32 });
    const warned = await one<{ n: number }>(
      "select count(*)::int as n from public.pos_warnings where order_id = $1 and kind = 'offline_price'",
      [s.id],
    );
    expect(warned.n).toBe(0);
  });

  it("takes GCash with its reference number", async () => {
    const s = sale({ method: "gcash", received: null, reference: "GC12345" });
    await upload(s);
    const paid = await one<{ method: string; reference: string }>(
      "select method, reference from public.pos_payments where order_id = $1",
      [s.id],
    );
    expect(paid).toEqual({ method: "gcash", reference: "GC12345" });
  });

  it("is recorded even when the stock was not enough, and the manager is told", async () => {
    const s = sale({ lines: [line(), line()], received: 224 });
    await upload(s);
    const short = await one<{ n: number }>(
      "select count(*)::int as n from public.pos_warnings where order_id = $1 and kind = 'shortage'",
      [s.id],
    );
    // Both servings of this sale, as the earlier sales used up the stock.
    expect(short.n).toBeGreaterThan(0);
    const left = await one<{ q: number }>(
      "select coalesce(sum(quantity), 0)::float as q from public.stock_movements where ingredient_id = $1",
      [pork],
    );
    expect(left.q).toBe(0);
  });

  it("refuses money that does not cover the total, and saves nothing", async () => {
    const s = sale({ received: 50 });
    await expect(upload(s)).rejects.toThrow("cash_short");
    const count = await one<{ n: number }>(
      "select count(*)::int as n from public.pos_orders where id = $1",
      [s.id],
    );
    expect(count.n).toBe(0);
  });

  it("refuses an amount above the price", async () => {
    await expect(upload(sale({ lines: [line({ amount: 500 })], received: 600 }))).rejects.toThrow(
      "amount_required",
    );
  });

  it("waits for a shift to be open", async () => {
    await db.query(
      "update public.pos_shifts set closed_by = $1, closed_at = now(), expected_cash = 0, counted_cash = 0 where closed_at is null",
      [people.cashier],
    );
    await expect(upload(sale())).rejects.toThrow("shift_required");
  });

  it("is only for people who can take payment", async () => {
    await expect(upload(sale(), "kitchen")).rejects.toThrow();
    await expect(upload(sale(), "otherManager")).rejects.toThrow();
  });

  it("gives the tablet what it needs to work out a total", async () => {
    expect(await call("cashier", "pos_offline_setup", BRUNCH)).toEqual({
      vatRegistered: true,
      vatRate: 12,
      servicePct: 10,
      bundles: {},
    });
  });

  it("is charged the same on the tablet as by the database", async () => {
    const prices = [1, 7.5, 49, 55.55, 99.99, 112, 125.05, 333.33, 1000.01];
    for (const price of prices) {
      for (const discounted of [false, true]) {
        const card = { name: "Ana Cruz", id_number: "SC-123", kind: "senior" };
        const id = randomUUID();
        const tablet = priceSale(
          [{ id, price, regularPrice: null, isCombo: false, discounted }],
          { vatRegistered: true, vatRate: 12, servicePct: 10 },
          "dine_in",
        );
        const s = sale({
          orderType: "dine_in",
          tableNo: "9",
          service: tablet.service,
          received: 2000,
          lines: [
            line({
              id,
              price,
              amount: tablet.lines[0]!.amount,
              vat: tablet.lines[0]!.vat,
              applied: tablet.lines[0]!.applied,
              cardholder: discounted ? card : null,
            }),
          ],
        });
        await upload(s);
        const cards = discounted ? [{ ...card, line_ids: [id] }] : [];
        const [server] = (
          await db.query<{ amount: number; vat: number }>(
            "select amount::float as amount, vat::float as vat from public.pos_price_lines($1, $2::jsonb)",
            [s.id, JSON.stringify(cards)],
          )
        ).rows;
        const totals = await one<{ service: number }>(
          "select service::float as service from public.pos_totals($1, $2::jsonb)",
          [s.id, JSON.stringify(cards)],
        );
        expect([price, server!.amount, server!.vat, totals.service]).toEqual([
          price,
          tablet.lines[0]!.amount,
          tablet.lines[0]!.vat,
          tablet.service,
        ]);
      }
    }
  });
});
