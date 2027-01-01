// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, RESTAURANT, runAs, type Person } from "./database";

/** Calls the purchasing functions as different employees, in a private in-memory database. */
let db: PGlite;
let freezer: string;
let rice: string;
let oil: string;
let supplier: string;
let otherSupplier: string;

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const yesterday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(
  new Date(Date.now() - 86_400_000),
);

interface Outcome {
  id: string;
  reference: string;
  status: string;
}

/** Calls a database function as one employee and returns its result. */
async function call<T = null>(person: Person | "anonymous", name: string, ...args: unknown[]) {
  const [row] = await runAs<{ result: T }>(
    db,
    person,
    `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(", ")}) as result`,
    args.map((arg) =>
      typeof arg === "object" && arg !== null && !(Array.isArray(arg) && typeof arg[0] === "string")
        ? JSON.stringify(arg)
        : arg,
    ),
  );
  return row!.result;
}

interface Line {
  ingredient_id: string;
  quantity: number;
  unit: string;
  price: number;
}

const riceLine = (quantity = 4, price = 1000, unit = "sack"): Line => ({
  ingredient_id: rice,
  quantity,
  unit,
  price,
});

async function request(person: Person, lines: Line[], id: string = randomUUID()): Promise<Outcome> {
  const result = await call<Omit<Outcome, "id">>(
    person,
    "save_purchase_request",
    id,
    BRUNCH,
    supplier,
    today,
    "Weekly stock",
    lines,
    true,
  );
  return { id, ...result };
}

async function approvedRequest(lines: Line[]): Promise<string> {
  const { id } = await request("purchasing", lines);
  await call("owner", "review_purchase_request", id, true, null);
  return id;
}

interface OrderOptions {
  id?: string;
  reason?: string;
  discount?: number;
  tax?: string;
  supplierId?: string;
  terms?: number;
  expected?: string;
}

async function order(
  person: Person,
  requestId: string | null,
  lines: Line[],
  options: OrderOptions = {},
): Promise<Outcome> {
  const id = options.id ?? randomUUID();
  const result = await call<Omit<Outcome, "id">>(
    person,
    "save_purchase_order",
    id,
    requestId,
    options.supplierId ?? supplier,
    options.expected ?? today,
    options.terms ?? 30,
    options.discount ?? 0,
    options.tax ?? "none",
    lines,
    options.reason ?? null,
  );
  return { id, ...result };
}

/** An approved order for these lines, written by the purchasing officer. */
async function openOrder(lines: Line[], options: OrderOptions = {}): Promise<string> {
  const placed = await order("purchasing", await approvedRequest(lines), lines, options);
  expect(placed.status).toBe("approved");
  return placed.id;
}

interface Delivered {
  ingredient_id?: string;
  delivered: number;
  rejected?: number;
  price?: number;
  condition?: string;
  expiry_date?: string;
}

interface ReceiveOptions {
  id?: string;
  document?: string;
  final?: boolean;
  photo?: boolean;
  discount?: number;
  tax?: string;
}

async function receive(
  person: Person,
  orderId: string,
  lines: Delivered[],
  options: ReceiveOptions = {},
): Promise<Outcome> {
  const id = options.id ?? randomUUID();
  let path: string | null = null;
  if (options.photo !== false) {
    path = `${BRUNCH}/${randomUUID()}.jpg`;
    await db.query("insert into storage.objects values ('purchase-documents', $1, null)", [path]);
  }
  const result = await call<Omit<Outcome, "id">>(
    person,
    "record_stock_receipt",
    id,
    orderId,
    "invoice",
    options.document ?? `INV-${randomUUID().slice(0, 8)}`,
    today,
    options.discount ?? 0,
    options.tax ?? "none",
    options.final ?? false,
    path,
    null,
    lines.map((line) => ({
      ingredient_id: rice,
      rejected: 0,
      price: 1000,
      storage_location_id: freezer,
      condition: line.rejected ? "damaged" : "good",
      ...line,
    })),
  );
  return { id, ...result };
}

/** A posted bill of ₱4,000. */
async function bill(document?: string): Promise<string> {
  const orderId = await openOrder([riceLine()]);
  const receipt = await receive(
    "custodian",
    orderId,
    [{ delivered: 4 }],
    document ? { document } : {},
  );
  expect(receipt.status).toBe("posted");
  return receipt.id;
}

async function method(name: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "select id from public.payment_methods where restaurant_id = $1 and name = $2",
    [RESTAURANT, name],
  );
  return rows[0]!.id;
}

async function pay(
  person: Person,
  receiptId: string,
  amount: number,
  name = "GCash",
  id: string = randomUUID(),
): Promise<Outcome> {
  const result = await call<Omit<Outcome, "id">>(
    person,
    "request_supplier_payment",
    id,
    BRUNCH,
    supplier,
    await method(name),
    null,
    [{ receipt_id: receiptId, amount }],
  );
  return { id, ...result };
}

async function balance(): Promise<number> {
  const suppliers = await call<{ id: string; balance: number }[]>("owner", "list_suppliers");
  return suppliers.find((item) => item.id === supplier)!.balance;
}

async function stock(ingredient = rice): Promise<{ quantity: number; cost: number | null }> {
  const { rows } = await db.query<{ quantity: string; cost: string | null }>(
    `select coalesce(sum(quantity), 0) as quantity, public.average_cost($1, $2) as cost
     from public.stock_movements where ingredient_id = $1`,
    [ingredient, BRUNCH],
  );
  const { quantity, cost } = rows[0]!;
  return { quantity: Number(quantity), cost: cost === null ? null : Number(cost) };
}

async function orderStatus(id: string): Promise<string> {
  const { rows } = await db.query<{ status: string }>(
    "select status from public.purchase_orders where id = $1",
    [id],
  );
  return rows[0]!.status;
}

async function issues(id: string): Promise<string[]> {
  const receipt = await call<{ issues: { code: string }[] }>("owner", "get_stock_receipt", id);
  return receipt.issues.map((issue) => issue.code);
}

async function addIngredient(name: string, base: string, purchase: string, factor: number) {
  const id = randomUUID();
  await call("owner", "save_ingredient", id, RESTAURANT, name, "rice", base, purchase, factor, [
    { branch_id: BRUNCH, minimum_stock: 0, storage_location_id: freezer },
  ]);
  return id;
}

async function addSupplier(name: string, items: string[]) {
  const id = randomUUID();
  await call("owner", "save_supplier", id, RESTAURANT, name, "Ana", "0917", "Market", 30, items);
  return id;
}

beforeAll(async () => {
  db = await createTestDatabase();
  const { rows } = await db.query<{ id: string }>(
    "select id from public.storage_locations where branch_id = $1 and name = 'Freezer'",
    [BRUNCH],
  );
  freezer = rows[0]!.id;
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    set session_replication_role = replica;
    delete from public.supplier_payment_lines; delete from public.supplier_payments;
    delete from public.stock_receipt_lines; delete from public.stock_receipts;
    delete from public.purchase_order_lines; delete from public.purchase_orders;
    delete from public.purchase_request_lines; delete from public.purchase_requests;
    delete from public.supplier_ingredients; delete from public.suppliers;
    delete from public.stock_requests; delete from public.stock_movements;
    delete from public.ingredient_branches; delete from public.ingredients; delete from public.audit_logs;
    set session_replication_role = origin;
  `);
  rice = await addIngredient("Rice", "kg", "sack", 25);
  oil = await addIngredient("Oil", "L", "box", 12);
  supplier = await addSupplier("Farm Supply", [rice, oil]);
  otherSupplier = await addSupplier("City Traders", [rice]);
});

describe("purchase requests", () => {
  it("lets a manager approve up to ₱10,000 and leaves more to the owner", async () => {
    const small = await request("purchasing", [riceLine(10, 1000)]);
    expect(small.status).toBe("pending");
    await call("manager", "review_purchase_request", small.id, true, null);

    const large = await request("purchasing", [riceLine(10, 1000.01)]);
    await expect(call("manager", "review_purchase_request", large.id, true, null)).rejects.toThrow(
      "over_limit",
    );
    await call("owner", "review_purchase_request", large.id, true, null);
  });

  it("does not let people approve their own request, whatever their limit", async () => {
    const { id } = await request("manager", [riceLine()]);
    await expect(call("manager", "review_purchase_request", id, true, null)).rejects.toThrow(
      "own_request",
    );
    await call("secondManager", "review_purchase_request", id, true, null);
  });

  it("follows a limit the owner changes", async () => {
    const { id } = await request("purchasing", [riceLine(20, 1000)]);
    const rules = (limits: unknown[]) =>
      call("owner", "save_purchasing_rules", RESTAURANT, 10, 5, 2, limits);
    await rules([{ role: "administrator", purpose: "purchase", max_amount: null }]);
    await expect(call("manager", "review_purchase_request", id, true, null)).rejects.toThrow(
      "not_allowed",
    );
    await call("administrator", "review_purchase_request", id, true, null);
    await rules([{ role: "manager", purpose: "purchase", max_amount: 10000 }]);
    await expect(
      call("manager", "save_purchasing_rules", RESTAURANT, 10, 5, 2, []),
    ).rejects.toThrow("not_allowed");
    const { rows } = await db.query<{ limits: string[] }>(
      `select new_values -> 'approval_limits' as limits from public.audit_logs
       where new_values ? 'approval_limits' order by id desc limit 1`,
    );
    expect(rows[0]!.limits).toEqual(["manager, purchase: ₱10,000.00"]);
  });

  it("never lets employees call a privileged function that builds its own SQL", async () => {
    const { rows } = await db.query(
      `select p.proname from pg_proc p
       where p.pronamespace = 'public'::regnamespace and p.prosecdef
         and has_function_privilege('authenticated', p.oid, 'execute')
         and p.prosrc ~* '\\mexecute\\M'`,
    );
    expect(rows).toEqual([]);
  });

  it("keeps drafts private and sends a form once", async () => {
    const id = randomUUID();
    const save = (submit: boolean) =>
      call("purchasing", "save_purchase_request", id, BRUNCH, null, null, "", [riceLine()], submit);
    await save(false);
    expect(await call("manager", "get_purchase_request", id)).toBeNull();
    await expect(save(true)).rejects.toThrow("reason_required");

    const same = randomUUID();
    const first = await request("purchasing", [riceLine()], same);
    expect(await request("purchasing", [riceLine(99)], same)).toEqual(first);
  });

  it("needs a reason to reject, and cannot be decided twice", async () => {
    const { id } = await request("purchasing", [riceLine()]);
    await expect(call("manager", "review_purchase_request", id, false, "")).rejects.toThrow(
      "reason_required",
    );
    await call("manager", "review_purchase_request", id, false, "Too much");
    await expect(call("owner", "review_purchase_request", id, true, null)).rejects.toThrow(
      "already_reviewed",
    );
  });
});

describe("purchase orders", () => {
  it("comes only from an approved request, once", async () => {
    const { id } = await request("purchasing", [riceLine()]);
    await expect(order("purchasing", id, [riceLine()])).rejects.toThrow("request_not_approved");
    await call("manager", "review_purchase_request", id, true, null);
    expect((await order("purchasing", id, [riceLine()])).status).toBe("approved");
    await expect(order("purchasing", id, [riceLine()])).rejects.toThrow("has_order");
  });

  it.each([
    ["a higher price", () => [riceLine(4, 1001)], {}],
    ["a larger quantity", () => [riceLine(5, 800)], {}],
    ["another supplier", () => [riceLine()], { useOther: true }],
  ])("waits for approval with %s than requested", async (_, lines, options) => {
    const requestId = await approvedRequest([riceLine()]);
    const placed = await order(
      "purchasing",
      requestId,
      lines(),
      "useOther" in options ? { supplierId: otherSupplier } : {},
    );
    expect(placed.status).toBe("pending");
    await expect(receive("custodian", placed.id, [{ delivered: 4 }])).rejects.toThrow(
      "order_not_open",
    );
  });

  it("refuses items nobody requested", async () => {
    const requestId = await approvedRequest([riceLine()]);
    await expect(
      order("purchasing", requestId, [{ ingredient_id: oil, quantity: 1, unit: "L", price: 1 }]),
    ).rejects.toThrow("not_requested");
  });

  it("needs a new approval after a material change, but not for a new delivery date", async () => {
    const id = await openOrder([riceLine()]);
    const later = "2099-01-01";
    const moved = await order("purchasing", null, [riceLine()], {
      id,
      reason: "Supplier is late",
      expected: later,
    });
    expect(moved.status).toBe("approved");
    const changed = await order("purchasing", null, [riceLine(3)], {
      id,
      reason: "Only three left",
      expected: later,
    });
    expect(changed.status).toBe("pending");
    await call("manager", "review_purchase_order", id, true, null);
    expect(await orderStatus(id)).toBe("approved");
  });

  it("lets the owner change an order at once, until something is delivered", async () => {
    const id = await openOrder([riceLine()]);
    const change = (quantity: number) =>
      order("owner", null, [riceLine(quantity)], { id, reason: "More guests expected" });
    expect((await change(9)).status).toBe("approved");
    await receive("custodian", id, [{ delivered: 9 }]);
    await expect(change(10)).rejects.toThrow("order_not_open");
  });

  it("cannot be approved by whoever changed it", async () => {
    const id = await openOrder([riceLine()]);
    await order("manager", null, [riceLine(3)], { id, reason: "Fewer needed" });
    await expect(call("manager", "review_purchase_order", id, true, null)).rejects.toThrow(
      "own_request",
    );
  });

  it("computes discounts and tax", async () => {
    const lines = [riceLine(4, 1000)];
    const id = await openOrder(lines, { discount: 200, tax: "included" });
    const { amounts } = await call<{ amounts: object }>("owner", "get_purchase_order", id);
    // 3,800 with 12% inside: 3,800 × 12 / 112
    expect(amounts).toEqual({ subtotal: 4000, discount: 200, tax: 407.14, total: 3800 });
  });
});

describe("receiving", () => {
  it("adds accepted quantities, not ordered ones, and keeps the rest outstanding", async () => {
    const id = await openOrder([riceLine(4)]);
    await receive("custodian", id, [{ delivered: 3 }]);
    expect(await stock()).toEqual({ quantity: 75, cost: 40 });
    expect(await orderStatus(id)).toBe("approved");
    const { lines } = await call<{ lines: { accepted: number; outstanding: number }[] }>(
      "custodian",
      "get_purchase_order",
      id,
    );
    expect(lines[0]).toMatchObject({ accepted: 3, outstanding: 1 });
    await receive("custodian", id, [{ delivered: 1 }]);
    expect(await stock()).toMatchObject({ quantity: 100 });
    expect(await orderStatus(id)).toBe("completed");
  });

  it("averages the real cost per kg across units, discount included", async () => {
    // 2 sacks (50 kg) at ₱1,000 = ₱40 per kg, then 50 kg at ₱60 less a 10% discount = ₱54.
    await receive("custodian", await openOrder([riceLine(2)]), [{ delivered: 2 }]);
    const byKilo = await openOrder([riceLine(50, 60, "kg")], { discount: 300 });
    await receive("custodian", byKilo, [{ delivered: 50, price: 60 }], { discount: 300 });
    expect(await stock()).toEqual({ quantity: 100, cost: 47 });
  });

  it("counts VAT as cost for a non-VAT restaurant, and leaves it out for a VAT one", async () => {
    const buy = async () => {
      const lines = [riceLine(1)];
      const { id } = await order("purchasing", await approvedRequest(lines), lines, {
        tax: "added",
      });
      await call("owner", "review_purchase_order", id, true, null);
      await receive("custodian", id, [{ delivered: 1 }], { tax: "added" });
      const { rows } = await db.query<{ unit_cost: string }>(
        "select unit_cost from public.stock_movements order by id desc limit 1",
      );
      return Number(rows[0]!.unit_cost);
    };
    expect(await buy()).toBe(44.8);
    const setTax = (value: string) =>
      db.query(
        "update public.restaurant_settings set tax_registration = $1 where restaurant_id = $2",
        [value, RESTAURANT],
      );
    await setTax("vat");
    expect(await buy()).toBe(40);
    await setTax("non-vat");
  });

  it("holds a delivery back until someone else approves a discrepancy", async () => {
    const id = await openOrder([riceLine(4)]);
    // 3% above the ordered price, with a 2% tolerance.
    const receipt = await receive("custodian", id, [{ delivered: 4, price: 1030 }]);
    expect(receipt.status).toBe("pending");
    expect(await issues(receipt.id)).toEqual(["price"]);
    expect((await stock()).quantity).toBe(0);
    await expect(call("custodian", "review_stock_receipt", receipt.id, true, null)).rejects.toThrow(
      "own_request",
    );
    await call("manager", "review_stock_receipt", receipt.id, true, "Agreed by phone");
    expect(await stock()).toEqual({ quantity: 100, cost: 41.2 });
  });

  it("lets small differences through", async () => {
    const id = await openOrder([riceLine(100, 40, "kg")]);
    const receipt = await receive("custodian", id, [{ delivered: 104, rejected: 1, price: 40.8 }]);
    expect(receipt.status).toBe("posted");
  });

  it.each([
    ["over", [{ delivered: 5 }], {}],
    ["short", [{ delivered: 3 }], { final: true }],
    ["rejected", [{ delivered: 4, rejected: 1 }], {}],
    ["no_photo", [{ delivered: 4 }], { photo: false }],
  ] as [string, Delivered[], ReceiveOptions][])("flags %s", async (code, lines, options) => {
    const receipt = await receive("custodian", await openOrder([riceLine(4)]), lines, options);
    expect(receipt.status).toBe("pending");
    expect(await issues(receipt.id)).toEqual([code]);
  });

  it("flags a delivery received by the person who ordered it", async () => {
    const placed = await order("manager", await approvedRequest([riceLine()]), [riceLine()]);
    const receipt = await receive("manager", placed.id, [{ delivered: 4 }]);
    expect(await issues(receipt.id)).toEqual(["same_person"]);
  });

  it("owes and stocks nothing when a delivery is rejected by the approver", async () => {
    const id = await openOrder([riceLine(4)]);
    const receipt = await receive("custodian", id, [{ delivered: 4, price: 2000 }]);
    await call("manager", "review_stock_receipt", receipt.id, false, "Wrong price");
    expect((await stock()).quantity).toBe(0);
    expect(await balance()).toBe(0);
    // The corrected delivery can use the same order.
    expect((await receive("custodian", id, [{ delivered: 4 }])).status).toBe("posted");
  });

  it("refuses the same invoice twice, however it is typed", async () => {
    await bill("INV-00123");
    const next = await openOrder([riceLine()]);
    await expect(
      receive("custodian", next, [{ delivered: 4 }], { document: "inv 123" }),
    ).rejects.toThrow("duplicate_document");
    expect((await stock()).quantity).toBe(100);
  });

  it("records a form sent twice once", async () => {
    const id = await openOrder([riceLine(4)]);
    const same = { id: randomUUID(), document: "A1" };
    const first = await receive("custodian", id, [{ delivered: 1 }], same);
    expect(await receive("custodian", id, [{ delivered: 1 }], same)).toEqual(first);
    expect((await stock()).quantity).toBe(25);
  });

  it("does not let two waiting deliveries fill the same order", async () => {
    const id = await openOrder([riceLine(4)]);
    const options = { photo: false };
    expect(await issues((await receive("custodian", id, [{ delivered: 4 }], options)).id)).toEqual([
      "no_photo",
    ]);
    expect(await issues((await receive("custodian", id, [{ delivered: 4 }], options)).id)).toEqual([
      "over",
      "no_photo",
    ]);
  });

  it("refuses expired items and rejected items without a condition", async () => {
    const id = await openOrder([riceLine(4)]);
    await expect(
      receive("custodian", id, [{ delivered: 4, expiry_date: yesterday }]),
    ).rejects.toThrow("expired");
    await expect(
      receive("custodian", id, [{ delivered: 4, rejected: 1, condition: "good" }]),
    ).rejects.toThrow("condition_required");
  });

  it("reverses stock and bill together, only through Stock Receiving", async () => {
    const receiptId = await bill();
    const { rows } = await db.query<{ id: string }>("select id::text from public.stock_movements");
    await expect(
      call("owner", "request_stock_reversal", randomUUID(), rows[0]!.id, "Mistake"),
    ).rejects.toThrow("reverse_delivery");
    await expect(call("custodian", "reverse_stock_receipt", receiptId, "Mistake")).rejects.toThrow(
      "own_request",
    );
    await call("manager", "reverse_stock_receipt", receiptId, "Wrong order");
    expect((await stock()).quantity).toBe(0);
    expect(await balance()).toBe(0);
    const { rows: orders } = await db.query<{ status: string }>(
      "select status from public.purchase_orders",
    );
    expect(orders).toEqual([{ status: "approved" }]);
  });
});

describe("prices", () => {
  interface Price {
    latest: number;
    previous: number | null;
    average: number;
    lowest: number;
    usual: number | null;
    alert: boolean;
    suppliers: { name: string; latest: number }[];
  }
  const prices = async () => (await call<Price[]>("purchasing", "list_purchase_prices"))[0]!;

  it("compares suppliers per kg, whatever unit they sell in", async () => {
    await receive("custodian", await openOrder([riceLine(2, 1000)]), [{ delivered: 2 }]);
    const lines = [riceLine(50, 43, "kg")];
    const fromOther = await order("purchasing", await approvedRequest(lines), lines, {
      supplierId: otherSupplier,
    });
    await call("owner", "review_purchase_order", fromOther.id, true, null);
    await receive("custodian", fromOther.id, [{ delivered: 50, price: 43 }]);
    // 43 is 7.5% above 40, within the 10% alert.
    expect(await prices()).toMatchObject({
      latest: 43,
      previous: 40,
      average: 41.5,
      lowest: 40,
      alert: false,
      suppliers: [
        { name: "Farm Supply", latest: 40 },
        { name: "City Traders", latest: 43 },
      ],
    });
  });

  it("raises an alert above 10%", async () => {
    for (const price of [1000, 1101]) {
      const id = await openOrder([riceLine(2, price)]);
      await receive("custodian", id, [{ delivered: 2, price }]);
    }
    expect(await prices()).toMatchObject({ latest: 44.04, usual: 40, alert: true });
    const overview = await call<{ priceIncreases: unknown[] }>(
      "owner",
      "purchasing_overview",
      null,
    );
    expect(overview.priceIncreases).toHaveLength(1);
  });
});

describe("supplier payments", () => {
  it("lowers the balance once paid, in parts", async () => {
    const receiptId = await bill();
    expect(await balance()).toBe(4000);
    const part = await pay("manager", receiptId, 1500);
    expect(part.status).toBe("pending");
    expect(await balance()).toBe(4000);
    await expect(call("manager", "review_supplier_payment", part.id, true, null)).rejects.toThrow(
      "own_request",
    );
    await expect(
      call("secondManager", "review_supplier_payment", part.id, true, null),
    ).rejects.toThrow("not_allowed");
    await expect(
      call("manager", "complete_supplier_payment", part.id, today, "G-1", null),
    ).rejects.toThrow("payment_not_approved");
    await call("owner", "review_supplier_payment", part.id, true, null);
    await call("manager", "complete_supplier_payment", part.id, today, "G-1", null);
    expect(await balance()).toBe(2500);
    const rest = await pay("owner", receiptId, 2500, "Cash");
    await call("owner", "complete_supplier_payment", rest.id, today, null, null);
    expect(await balance()).toBe(0);
  });

  it("never exceeds what is still owed, counting payments that wait", async () => {
    const receiptId = await bill();
    await expect(pay("manager", receiptId, 4000.01)).rejects.toThrow("over_balance");
    await pay("manager", receiptId, 3000);
    await expect(pay("secondManager", receiptId, 1000.01)).rejects.toThrow("over_balance");
    const same = randomUUID();
    const first = await pay("manager", receiptId, 1000, "GCash", same);
    expect(await pay("manager", receiptId, 1000, "GCash", same)).toEqual(first);
  });

  it("uses one GCash reference once, and requires it", async () => {
    const [one, two] = [
      await pay("owner", await bill(), 4000),
      await pay("owner", await bill(), 4000),
    ];
    const complete = (id: string, reference: string | null) =>
      call("owner", "complete_supplier_payment", id, today, reference, null);
    await expect(complete(one.id, null)).rejects.toThrow("reference_required");
    await complete(one.id, "0099 1234");
    await expect(complete(two.id, "00991234")).rejects.toThrow("duplicate_reference");
    await expect(complete(one.id, "5")).rejects.toThrow("payment_not_approved");
  });

  it("puts the amount back when a payment is reversed, and blocks reversing a paid delivery", async () => {
    const receiptId = await bill();
    const { id } = await pay("owner", receiptId, 4000, "Cash");
    await call("owner", "complete_supplier_payment", id, today, null, null);
    await expect(call("owner", "reverse_stock_receipt", receiptId, "Mistake")).rejects.toThrow(
      "has_payments",
    );
    await expect(call("manager", "reverse_supplier_payment", id, "Mistake")).rejects.toThrow(
      "not_allowed",
    );
    await call("owner", "reverse_supplier_payment", id, "Check bounced");
    expect(await balance()).toBe(4000);
  });

  it("does not touch stock or its value", async () => {
    const receiptId = await bill();
    const before = await stock();
    const { id } = await pay("owner", receiptId, 4000, "Cash");
    await call("owner", "complete_supplier_payment", id, today, null, null);
    expect(await stock()).toEqual(before);
  });
});

describe("access", () => {
  it("shows another branch nothing and refuses its actions", async () => {
    const receiptId = await bill();
    const { rows } = await db.query<{ id: string; request_id: string }>(
      "select id, request_id from public.purchase_orders",
    );
    for (const name of [
      "list_suppliers",
      "list_purchase_requests",
      "list_purchase_orders",
      "list_stock_receipts",
      "list_supplier_payments",
      "list_purchase_prices",
      "list_purchase_approvals",
    ]) {
      expect(await call("otherManager", name), name).toEqual([]);
    }
    expect(await call("otherManager", "list_supplier_bills", null)).toEqual([]);
    expect(await call("otherManager", "get_purchase_order", rows[0]!.id)).toBeNull();
    expect(await call("otherManager", "get_purchase_request", rows[0]!.request_id)).toBeNull();
    expect(await call("otherManager", "get_stock_receipt", receiptId)).toBeNull();
    expect(await call("otherManager", "purchasing_overview", BRUNCH)).toMatchObject({
      month: 0,
      owed: 0,
      openOrders: 0,
    });
    await expect(request("otherManager", [riceLine()])).rejects.toThrow("not_allowed");
    await expect(pay("otherManager", receiptId, 1)).rejects.toThrow("not_allowed");
    await expect(
      call("otherManager", "reverse_stock_receipt", receiptId, "Mistake"),
    ).rejects.toThrow("not_allowed");
    const { id } = await request("purchasing", [riceLine()]);
    await expect(call("otherManager", "review_purchase_request", id, true, null)).rejects.toThrow(
      "not_allowed",
    );
  });

  it("keeps roles to their own work", async () => {
    const id = await openOrder([riceLine()]);
    await expect(request("custodian", [riceLine()])).rejects.toThrow("not_allowed");
    await expect(receive("purchasing", id, [{ delivered: 4 }])).rejects.toThrow("not_allowed");
    await expect(receive("cashier", id, [{ delivered: 4 }])).rejects.toThrow("not_allowed");
    const receiptId = await bill();
    await expect(pay("purchasing", receiptId, 1)).rejects.toThrow("not_allowed");
    await expect(pay("custodian", receiptId, 1)).rejects.toThrow("not_allowed");
    expect(await call("cashier", "list_suppliers")).toEqual([]);
    await expect(call("anonymous", "list_suppliers")).rejects.toThrow("permission denied");
  });

  it("hides prices from the inventory custodian", async () => {
    const id = await openOrder([riceLine()]);
    const receipt = await receive("custodian", id, [{ delivered: 4, price: 1500 }]);
    const seen = JSON.stringify([
      await call("custodian", "get_purchase_order", id),
      await call("custodian", "list_purchase_orders"),
      await call("custodian", "get_stock_receipt", receipt.id),
      await call("custodian", "list_stock_receipts"),
      await call("custodian", "list_purchase_prices"),
      await call("custodian", "list_supplier_bills", null),
    ]);
    expect(seen).not.toMatch(/1500|1000|6000|4000/);
    expect(seen).toContain('"code":"price"');
  });

  it("closes every purchasing table to direct reads and writes", async () => {
    for (const table of [
      "suppliers",
      "purchase_requests",
      "purchase_orders",
      "stock_receipts",
      "supplier_payments",
      "approval_limits",
      "payment_methods",
    ]) {
      for (const sql of [`select * from public.${table}`, `delete from public.${table}`]) {
        await expect(runAs(db, "owner", sql), sql).rejects.toThrow("permission denied");
      }
    }
    await expect(
      call("owner", "post_stock_receipt", randomUUID(), people.owner, null),
    ).rejects.toThrow("permission denied");
  });

  it("only takes photos into the person's own branch, and never replaces one", async () => {
    const add = (person: Person, name: string) =>
      runAs(
        db,
        person,
        "insert into storage.objects values ('purchase-documents', $1, $2) returning name",
        [name, people[person]],
      );
    await add("custodian", `${BRUNCH}/a.jpg`);
    await expect(add("otherCustodian", `${BRUNCH}/b.jpg`)).rejects.toThrow("row-level security");
    await expect(add("cashier", `${BRUNCH}/c.jpg`)).rejects.toThrow("row-level security");
    const read = "select name from storage.objects where name like '%/a.jpg'";
    expect(await runAs(db, "manager", read)).toHaveLength(1);
    expect(await runAs(db, "otherManager", read)).toHaveLength(0);
    expect(
      await runAs(db, "owner", "update storage.objects set name = 'x' returning name"),
    ).toHaveLength(0);
    expect(await runAs(db, "owner", "delete from storage.objects returning name")).toHaveLength(0);
  });
});

describe("the record", () => {
  it("numbers documents without gaps, even when a form was refused or saved again", async () => {
    const number = (reference: string) => Number(reference.slice(3));
    const first = await openOrder([riceLine()]);
    await order("owner", null, [riceLine(5)], { id: first, reason: "One more sack" });
    const { reference } = await receive("owner", first, [{ delivered: 1 }], { document: "A-1" });
    await expect(receive("owner", first, [{ delivered: 1 }], { document: "A-1" })).rejects.toThrow(
      "duplicate_document",
    );
    const next = await receive("owner", first, [{ delivered: 1 }], { document: "A-2" });
    expect(number(next.reference) - number(reference)).toBe(1);

    const before = await db.query<{ number: string }>("select number from public.purchase_orders");
    const after = await order("purchasing", await approvedRequest([riceLine()]), [riceLine()]);
    expect(number(after.reference) - Number(before.rows[0]!.number)).toBe(1);
  });

  it("cannot be changed or deleted once posted, even by server code", async () => {
    const { id } = await pay("owner", await bill(), 4000, "Cash");
    await call("owner", "complete_supplier_payment", id, today, null, null);
    for (const sql of [
      "update public.stock_receipts set total = 1",
      "update public.stock_receipts set status = 'rejected'",
      "delete from public.stock_receipts",
      "delete from public.stock_receipt_lines",
      "update public.supplier_payments set amount = 1",
      "delete from public.supplier_payments",
      "delete from public.supplier_payment_lines",
      "truncate public.supplier_payments cascade",
      "delete from public.purchase_orders",
      "delete from public.purchase_requests",
    ]) {
      await expect(db.exec(sql), sql).rejects.toThrow("ledger_is_permanent");
    }
  });

  it("logs each step with the person who did it", async () => {
    const { id } = await pay("owner", await bill(), 4000, "Cash");
    await call("owner", "complete_supplier_payment", id, today, null, null);
    await call("owner", "reverse_supplier_payment", id, "Wrong bill");
    const { rows } = await db.query<{ step: string }>(
      `select actor_name || ' ' || action || ' ' || entity as step from public.audit_logs
       where entity not in ('ingredient', 'supplier') order by id`,
    );
    expect(rows.map((row) => row.step)).toEqual([
      "purchasing submitted purchase_request",
      "owner approved purchase_request",
      "purchasing created purchase_order",
      "purchasing matched purchase_order",
      "custodian posted stock_receipt",
      "owner submitted supplier_payment",
      "owner approved supplier_payment",
      "owner paid supplier_payment",
      "owner reversed supplier_payment",
    ]);
  });
});

describe("VAT on a delivery", () => {
  const registration = (value: string) =>
    db.query(
      "update public.restaurant_settings set tax_registration = $1 where restaurant_id = $2",
      [value, RESTAURANT],
    );
  beforeEach(() => registration("vat"));
  afterAll(() => registration("non-vat"));

  it("waits for approval when VAT is added to an order that had none", async () => {
    const id = await openOrder([riceLine()]);
    const receipt = await receive("custodian", id, [{ delivered: 4 }], { tax: "added" });
    expect(receipt.status).toBe("pending");
    expect(await issues(receipt.id)).toContain("tax");
  });

  it("posts at once when the VAT choice matches the order", async () => {
    const id = await openOrder([riceLine()], { tax: "included" });
    const receipt = await receive("custodian", id, [{ delivered: 4 }], { tax: "included" });
    expect(receipt.status).toBe("posted");
  });
});
