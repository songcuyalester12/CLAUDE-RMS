// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, RESTAURANT, runAs, type Person } from "./database";

/** Calls the point of sale functions as different employees, in a private in-memory database. */
let db: PGlite;
let freezer: string;
let chiller: string;
let category: string;
let waiter: string;

async function call<T = null>(person: Person | "waiter", name: string, ...args: unknown[]) {
  const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as result`;
  const values = args.map((arg) =>
    typeof arg === "object" && arg !== null && !(Array.isArray(arg) && typeof arg[0] === "string")
      ? JSON.stringify(arg)
      : arg,
  );
  if (person !== "waiter") {
    const [row] = await runAs<{ result: T }>(db, person, sql, values);
    return row!.result;
  }
  return db.transaction(async (tx) => {
    await tx.query("select set_config('test.uid', $1, true)", [waiter]);
    await tx.exec("set local role authenticated");
    return (await tx.query<{ result: T }>(sql, values)).rows[0]!.result;
  });
}

const rows = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows;

async function ingredient(name: string, stock = 0, location = freezer) {
  const id = randomUUID();
  await call("owner", "save_ingredient", id, RESTAURANT, name, "rice", "kg", "kg", 1, [
    { branch_id: BRUNCH, minimum_stock: 0, storage_location_id: freezer },
  ]);
  if (stock > 0) await addStock(id, stock, location);
  return id;
}

async function addStock(id: string, quantity: number, location: string) {
  await call(
    "owner",
    "submit_stock_request",
    randomUUID(),
    "opening_balance",
    BRUNCH,
    location,
    id,
    quantity,
    "kg",
    50,
    "Opening stock",
  );
}

async function onHand(id: string) {
  const [row] = await rows<{ q: string }>(
    "select coalesce(sum(quantity), 0) as q from public.stock_movements where ingredient_id = $1",
    [id],
  );
  return Number(row!.q);
}

interface Item {
  id: string;
  size: string;
}

async function menuItem(
  name: string,
  price: number | null,
  options: { regular?: number | undefined; combo?: { size_id: string; quantity: number }[] } = {},
): Promise<Item> {
  const item = { id: randomUUID(), size: randomUUID() };
  await call(
    "owner",
    "save_menu_item",
    item.id,
    {
      restaurant_id: RESTAURANT,
      kind: options.combo ? "combo" : "dish",
      category_id: category,
      name,
      dine_in: true,
      takeout: true,
    },
    [{ id: item.size, name: "Regular" }],
    [{ branch_id: BRUNCH, status: "active" }],
    "{}",
    options.combo ?? [],
  );
  if (price !== null) await setPrice(item, price, options.regular);
  return item;
}

function setPrice(item: Item, price: number, regular?: number) {
  return call("owner", "request_menu_prices", randomUUID(), item.id, BRUNCH, "New price", [
    { size_id: item.size, price, regular_price: regular ?? null },
  ]);
}

async function recipe(
  item: Item,
  lines: { ingredient_id: string; quantity: number; unit?: string; takeout_only?: boolean }[],
) {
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
      menu_item_id: item.id,
      servings: 1,
      serving_size: 1,
      serving_unit: "pcs",
      sizes: { [item.size]: 1 },
    },
    lines.map((line) => ({
      unit: "kg",
      is_packaging: line.takeout_only ?? false,
      ...line,
    })),
    true,
  );
}

const serving = (item: Item) => ({ id: randomUUID(), size_id: item.size });

async function order(
  lines: { id: string; size_id: string }[],
  options: { id?: string; type?: string; person?: Person | "waiter"; remove?: string[] } = {},
) {
  const id = options.id ?? randomUUID();
  await call(
    options.person ?? "cashier",
    "save_pos_order",
    id,
    BRUNCH,
    options.type ?? "dine_in",
    "4",
    lines,
    options.remove ?? "{}",
  );
  return id;
}

interface OrderView {
  status: string;
  refund: number;
  lines: { id: string; price: number; regularPrice: number | null; cancelled: boolean }[];
}
const view = (id: string) => call<OrderView>("cashier", "get_pos_order", id);
const send = (id: string) =>
  call<{ sent: number; warnings: number }>("cashier", "send_pos_order", id);
const warnings = () =>
  rows<{ kind: string; quantity: string | null }>(
    "select kind, quantity from public.pos_warnings where not voided order by id",
  );

interface Quote {
  total: number;
  discount: number;
  vat: number;
  lines: { id: string; amount: number; applied: string }[];
}
const card = (ids: string[]) => [
  { name: "Lola Cruz", id_number: "SC-123", kind: "senior", line_ids: ids },
];
const pay = (
  id: string,
  received: number | null,
  cardholders: unknown[] = [],
  method = "cash",
  reference: string | null = null,
  expected?: number,
) =>
  call<Quote>("cashier", "quote_pos_order", id, cardholders)
    .catch(() => ({ total: 0 }))
    .then((seen) =>
      call<{ total: number; change: number }>(
        "cashier",
        "pay_pos_order",
        id,
        method,
        received,
        reference,
        cardholders,
        expected ?? seen.total,
      ),
    );

const registration = (value: string) =>
  db.query("update public.restaurant_settings set tax_registration = $1 where restaurant_id = $2", [
    value,
    RESTAURANT,
  ]);

beforeAll(async () => {
  db = await createTestDatabase();
  const locations = await rows<{ id: string }>(
    "select id from public.storage_locations where branch_id = $1 and name = 'Freezer'",
    [BRUNCH],
  );
  freezer = locations[0]!.id;
  chiller = randomUUID();
  await call("owner", "save_storage_location", chiller, BRUNCH, "Back shelf");
  category = randomUUID();
  await call("owner", "save_menu_category", category, RESTAURANT, "Meals", true);
  waiter = randomUUID();
  await db.query("insert into auth.users (id) values ($1)", [waiter]);
  await call("owner", "register_employee", waiter, "Wally", "wally", "waiter", [BRUNCH]);
  await db.query("update public.employee_profiles set must_change_password = false where id = $1", [
    waiter,
  ]);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    set session_replication_role = replica;
    delete from public.pos_cancellations; delete from public.pos_warnings;
    delete from public.pos_order_lines; delete from public.pos_orders;
    delete from public.menu_price_lines; delete from public.menu_price_requests;
    delete from public.recipe_lines; delete from public.recipe_versions; delete from public.recipes;
    delete from public.menu_combo_items; delete from public.menu_item_branches;
    delete from public.menu_item_sizes; delete from public.menu_items;
    delete from public.stock_requests; delete from public.stock_movements;
    delete from public.ingredient_branches; delete from public.ingredients;
    delete from public.pos_cash_outs; delete from public.pos_shifts;
    set session_replication_role = origin;
  `);
  // Payments are only taken while a shift is open.
  await runAs(db, "cashier", "select public.open_pos_shift($1, $2, 0)", [randomUUID(), BRUNCH]);
  await registration("non-vat");
});

describe("waiter", () => {
  it("can take orders but not payments, and cannot open inventory", async () => {
    const can = async (name: string, value: string) => call<boolean>("waiter", name, value);
    expect(await can("can_do", "pos.order")).toBe(true);
    expect(await can("can_do", "pos.pay")).toBe(false);
    expect(await can("can_use_module", "point-of-sale")).toBe(true);
    expect(await can("can_use_module", "inventory")).toBe(false);
  });
});

describe("promo prices", () => {
  it("keeps the regular price through approval", async () => {
    const item = await menuItem("Promo meal", 90, { regular: 112 });
    const [row] = await rows<{ r: string }>("select public.menu_regular_price($1, $2) as r", [
      item.size,
      BRUNCH,
    ]);
    expect(Number(row!.r)).toBe(112);
    await setPrice(item, 90, 120);
    const menu = await call<{ items: { id: string; branches: { regularPrices: object }[] }[] }>(
      "owner",
      "list_menu",
    );
    expect(menu.items[0]!.branches[0]!.regularPrices).toEqual({ [item.size]: 120 });
    const history = await call<{ lines: { regularPrice: number | null }[] }[]>(
      "owner",
      "list_menu_prices",
      item.id,
    );
    expect(history.map((entry) => entry.lines[0]!.regularPrice).sort()).toEqual([112, 120]);
  });

  it("refuses a regular price that is not higher, and one on a bundle", async () => {
    await expect(menuItem("Bad", 90, { regular: 90 })).rejects.toThrow("regular_price_low");
    const dish = await menuItem("Rice", 20);
    await expect(
      menuItem("Combo", 30, { regular: 40, combo: [{ size_id: dish.size, quantity: 2 }] }),
    ).rejects.toThrow("not_allowed_for_combo");
  });
});

describe("orders", () => {
  it("copies the price and keeps it after a price change", async () => {
    const item = await menuItem("Adobo", 100);
    const line = serving(item);
    const id = await order([line]);
    await setPrice(item, 150);
    await send(id);
    expect((await view(id)).lines[0]!.price).toBe(100);
    expect((await pay(id, 100)).total).toBe(100);
  });

  it("refuses a dish without a price", async () => {
    const item = await menuItem("Soup", null);
    await expect(order([serving(item)])).rejects.toThrow("not_sellable");
  });

  it("works out a bundle's regular price from its dishes", async () => {
    const a = await menuItem("A", 60);
    const b = await menuItem("B", 50);
    const combo = await menuItem("AB", 100, {
      combo: [
        { size_id: a.size, quantity: 1 },
        { size_id: b.size, quantity: 1 },
      ],
    });
    const id = await order([serving(combo)]);
    expect((await view(id)).lines[0]!.regularPrice).toBe(110);
  });

  it("records the same form once and hides it from another branch", async () => {
    const item = await menuItem("Adobo", 100);
    const line = serving(item);
    const id = await order([line]);
    await order([line], { id });
    expect((await view(id)).lines).toHaveLength(1);
    await expect(call("otherManager", "get_pos_order", id)).rejects.toThrow("not_allowed");
  });

  it("keeps another device's dishes when saving", async () => {
    const item = await menuItem("Adobo", 100);
    const id = await order([serving(item)]);
    await order([serving(item)], { id, person: "waiter" });
    expect((await view(id)).lines).toHaveLength(2);
  });
});

describe("sending to the kitchen", () => {
  async function dish(stock: number, need: number) {
    const rice = await ingredient("Rice", stock);
    const item = await menuItem("Meal", 100);
    await recipe(item, [{ ingredient_id: rice, quantity: need }]);
    return { rice, item };
  }

  it("deducts a sent dish once", async () => {
    const { rice, item } = await dish(1, 0.2);
    const id = await order([serving(item)]);
    await send(id);
    expect((await send(id)).sent).toBe(0);
    expect(await onHand(rice)).toBe(0.8);
  });

  it("warns, and still sells, when an ingredient was never stocked", async () => {
    const { item } = await dish(0, 0.2);
    await send(await order([serving(item)]));
    expect((await warnings()).map((w) => w.kind)).toEqual(["shortage"]);
  });

  it("uses other locations before reporting a shortage", async () => {
    const { rice, item } = await dish(0.1, 0.2);
    await addStock(rice, 1, chiller);
    await send(await order([serving(item)]));
    expect(await onHand(rice)).toBe(0.9);
    expect(await warnings()).toEqual([]);
  });

  it("sells a dish without a recipe and warns", async () => {
    const item = await menuItem("Halo", 50);
    await send(await order([serving(item)]));
    expect((await warnings()).map((w) => w.kind)).toEqual(["no_recipe"]);
  });

  it("skips a quantity that rounds to zero", async () => {
    const rice = await ingredient("Rice", 1);
    const item = await menuItem("Meal", 100);
    await recipe(item, [{ ingredient_id: rice, quantity: 0.01, unit: "g" }]);
    await send(await order([serving(item)]));
    expect(await onHand(rice)).toBe(1);
  });

  it("takes takeout packaging only for takeout", async () => {
    const box = await ingredient("Box", 5);
    const rice = await ingredient("Rice", 5);
    const item = await menuItem("Meal", 100);
    await recipe(item, [
      { ingredient_id: rice, quantity: 0.2 },
      { ingredient_id: box, quantity: 1, takeout_only: true },
    ]);
    await send(await order([serving(item)]));
    expect(await onHand(box)).toBe(5);
    await send(await order([serving(item)], { type: "takeout" }));
    expect(await onHand(box)).toBe(4);
  });
});

describe("discount and payment", () => {
  async function one(price: number, regular?: number) {
    const item = await menuItem("Meal", price, { regular });
    const line = serving(item);
    return { line, id: await order([line]) };
  }
  const quote = (id: string, cards: unknown[]) =>
    call<Quote>("cashier", "quote_pos_order", id, cards);

  it.each([
    ["vat", 112, undefined, 80, "statutory", 0],
    ["non-vat", 100, undefined, 80, "statutory", 0],
    ["vat", 90, 112, 80, "statutory", 0],
    ["vat", 70, 112, 70, "promo", 7.5],
  ])("%s price %s regular %s charges %s", async (tax, price, regular, amount, applied, vat) => {
    await registration(tax);
    const { line, id } = await one(price, regular);
    const result = await quote(id, card([line.id]));
    expect(result.lines[0]).toMatchObject({ amount, applied });
    expect(result.vat).toBe(vat);
  });

  it("gives one discount per dish and requires name and ID", async () => {
    const { line, id } = await one(100);
    await expect(quote(id, [...card([line.id]), ...card([line.id])])).rejects.toThrow(
      "one_discount",
    );
    await expect(
      quote(id, [{ name: "", id_number: "", kind: "pwd", line_ids: [line.id] }]),
    ).rejects.toThrow("card_required");
  });

  it("refuses short cash and deducts nothing", async () => {
    const rice = await ingredient("Rice", 1);
    const item = await menuItem("Meal", 100);
    await recipe(item, [{ ingredient_id: rice, quantity: 0.2 }]);
    const id = await order([serving(item)]);
    await expect(pay(id, 99)).rejects.toThrow("cash_short");
    expect(await onHand(rice)).toBe(1);
    expect((await pay(id, 200)).change).toBe(100);
    expect(await onHand(rice)).toBe(0.8);
    expect((await pay(id, 200)).change).toBe(100);
  });

  it("needs a GCash reference and refuses a waiter", async () => {
    const { id } = await one(100);
    await expect(pay(id, null, [], "gcash")).rejects.toThrow("reference_required");
    await expect(call("waiter", "pay_pos_order", id, "cash", 100, null, [], 100)).rejects.toThrow(
      "not_allowed",
    );
    expect((await pay(id, null, [], "gcash", "GC-1")).total).toBe(100);
  });
});

describe("cancelling", () => {
  async function sent() {
    const rice = await ingredient("Rice", 1);
    const item = await menuItem("Meal", 100);
    await recipe(item, [{ ingredient_id: rice, quantity: 0.2 }]);
    const line = serving(item);
    const id = await order([line]);
    await send(id);
    return { rice, line, id };
  }
  const ask = async (id: string, line: string, person: Person = "cashier") => {
    const request = randomUUID();
    await call(person, "request_pos_cancel", request, id, [line], "Wrong dish");
    return request;
  };
  const review = (person: Person, id: string, approve: boolean, prepared = false) =>
    call(person, "review_pos_cancel", id, approve, prepared, approve ? null : "Already served");

  it.each([
    [false, 1],
    [true, 0.8],
  ])("prepared %s leaves %s in stock", async (prepared, left) => {
    const { rice, line, id } = await sent();
    await review("manager", await ask(id, line.id), true, prepared);
    expect(await onHand(rice)).toBe(left);
    expect((await view(id)).status).toBe("cancelled");
  });

  it("stops a manager approving their own request", async () => {
    const { line, id } = await sent();
    const request = await ask(id, line.id, "manager");
    await expect(review("manager", request, true)).rejects.toThrow("own_request");
    await expect(review("cashier", request, true)).rejects.toThrow("not_allowed");
  });

  it("blocks payment while waiting and changes nothing on rejection", async () => {
    const { rice, line, id } = await sent();
    const request = await ask(id, line.id);
    await expect(pay(id, 100)).rejects.toThrow("cancel_waiting");
    await review("manager", request, false);
    expect(await onHand(rice)).toBe(0.8);
    expect((await pay(id, 100)).total).toBe(100);
  });

  it("records the refund on a paid order and shows it to the manager", async () => {
    const { line, id } = await sent();
    await pay(id, 100);
    await review("manager", await ask(id, line.id), true, true);
    expect((await view(id)).refund).toBe(100);
    const overview = await call<{ paid: { count: number; cash: number; refunds: number } }>(
      "manager",
      "pos_manager_overview",
      BRUNCH,
    );
    expect(overview.paid).toMatchObject({ count: 1, cash: 100, refunds: 100 });
    await expect(call("cashier", "pos_manager_overview", BRUNCH)).rejects.toThrow("not_allowed");
  });

  it("lists a waiting and then a cancelled order for the cancelled tab", async () => {
    const { line, id } = await sent();
    const entry = async () =>
      (
        await call<
          { id: string; status: string; cancelWaiting: boolean; cancelReason: string | null }[]
        >("cashier", "pos_order_list", BRUNCH)
      ).find((order) => order.id === id);
    expect(await entry()).toMatchObject({ cancelWaiting: false, cancelReason: null });
    const request = await ask(id, line.id);
    expect(await entry()).toMatchObject({ status: "open", cancelWaiting: true });
    await review("manager", request, true);
    // Never paid, so only the cancellation date can keep it on the list.
    expect(await entry()).toMatchObject({
      status: "cancelled",
      cancelWaiting: false,
      cancelReason: "Wrong dish",
    });
  });

  it("lets the manager mark a warning checked", async () => {
    const item = await menuItem("Halo", 50);
    await send(await order([serving(item)]));
    const [warning] = await rows<{ id: number }>("select id from public.pos_warnings");
    await call("manager", "check_pos_warning", Number(warning!.id));
    const overview = await call<{ warnings: unknown[] }>("manager", "pos_manager_overview", BRUNCH);
    expect(overview.warnings).toEqual([]);
  });
});

describe("review fixes", () => {
  async function dish(name = "Meal") {
    const rice = await ingredient("Rice", 1);
    const item = await menuItem(name, 100);
    await recipe(item, [{ ingredient_id: rice, quantity: 0.2 }]);
    return { rice, item };
  }

  it("refuses payment when the total changed since it was shown", async () => {
    const { item } = await dish();
    const id = await order([serving(item)]);
    await order([serving(item)], { id, person: "waiter" });
    await expect(pay(id, null, [], "gcash", "GC-1", 100)).rejects.toThrow("total_changed");
    expect((await view(id)).status).toBe("open");
    expect((await pay(id, null, [], "gcash", "GC-1", 200)).total).toBe(200);
  });

  it("keeps recently paid orders reachable on later days", async () => {
    const { item } = await dish();
    const id = await order([serving(item)]);
    await pay(id, 100);
    await db.query("update public.pos_orders set paid_at = paid_at - interval '2 days'");
    const list = await call<{ id: string }[]>("cashier", "pos_order_list", BRUNCH);
    expect(list.map((entry) => entry.id)).toContain(id);
  });

  it("does not let a sale be reversed from Inventory", async () => {
    const { item } = await dish();
    await send(await order([serving(item)]));
    const [move] = await rows<{ id: number }>(
      "select id from public.stock_movements where source_key like 'sale:%'",
    );
    await expect(
      call("owner", "request_stock_reversal", randomUUID(), Number(move!.id), "Wrong entry"),
    ).rejects.toThrow("reverse_sale");
  });

  it("deducts the rest of a bundle when one dish has no recipe", async () => {
    const { rice, item } = await dish("Adobo");
    const drink = await menuItem("Drink", 30);
    const combo = await menuItem("Set", 120, {
      combo: [
        { size_id: item.size, quantity: 2 },
        { size_id: drink.size, quantity: 1 },
      ],
    });
    await send(await order([serving(combo)]));
    expect(await onHand(rice)).toBe(0.6);
    const overview = await call<{ warnings: { kind: string; item: string }[] }>(
      "manager",
      "pos_manager_overview",
      BRUNCH,
    );
    expect(overview.warnings).toHaveLength(1);
    expect(overview.warnings[0]).toMatchObject({ kind: "no_recipe" });
    expect(overview.warnings[0]!.item).toContain("Drink");
  });

  it("keeps the ordered price when the dish is made unavailable", async () => {
    const { item } = await dish();
    const id = await order([serving(item)]);
    await call("owner", "set_menu_status", item.id, BRUNCH, "unavailable");
    expect((await pay(id, 100)).total).toBe(100);
  });
});

describe("dish photos on the cashier screen", () => {
  it("gives the cashier the photo of a dish, or nothing when it has none", async () => {
    const plain = await menuItem("Plain", 50);
    const pictured = await menuItem("Pictured", 60);
    await db.query("update public.menu_items set image_path = $1 where id = $2", [
      `${RESTAURANT}/halo.jpg`,
      pictured.id,
    ]);
    const menu = await call<{ sizeId: string; imagePath: string | null }[]>(
      "cashier",
      "pos_menu",
      BRUNCH,
    );
    expect(menu.find((row) => row.sizeId === plain.size)!.imagePath).toBeNull();
    expect(menu.find((row) => row.sizeId === pictured.size)!.imagePath).toBe(
      `${RESTAURANT}/halo.jpg`,
    );
  });
});

describe("how many are left", () => {
  type Row = { sizeId: string; left: number | null; leftTakeout: number | null };
  const left = async (item: Item) =>
    (await call<Row[]>("cashier", "pos_menu", BRUNCH)).find((row) => row.sizeId === item.size)!;

  async function meal(rice: string, need: number, name = "Meal") {
    const item = await menuItem(name, 100);
    await recipe(item, [{ ingredient_id: rice, quantity: need }]);
    return item;
  }

  it("counts what the stock can still make", async () => {
    const item = await meal(await ingredient("Rice", 1.1), 0.2);
    expect((await left(item)).left).toBe(5);
    await send(await order([serving(item), serving(item)]));
    expect((await left(item)).left).toBe(3);
  });

  it("refuses more servings than are left", async () => {
    const item = await meal(await ingredient("Rice", 0.4), 0.2);
    await expect(order([serving(item), serving(item), serving(item)])).rejects.toThrow(
      "not_enough_stock",
    );
  });

  it("counts dishes that share an ingredient together", async () => {
    const rice = await ingredient("Rice", 0.3);
    const a = await meal(rice, 0.2, "A");
    const b = await meal(rice, 0.2, "B");
    await expect(order([serving(a), serving(b)])).rejects.toThrow("not_enough_stock");
  });

  it("refuses to send what another order took first", async () => {
    const rice = await ingredient("Rice", 0.2);
    const item = await meal(rice, 0.2);
    const first = await order([serving(item)]);
    const second = await order([serving(item)]);
    await send(first);
    await expect(send(second)).rejects.toThrow("not_enough_stock");
    expect(await onHand(rice)).toBe(0);
    expect((await left(item)).left).toBe(0);
  });

  it("limits a bundle by its dishes", async () => {
    const a = await meal(await ingredient("Rice", 1), 0.2, "A");
    const b = await meal(await ingredient("Egg", 0.4), 0.2, "B");
    const combo = await menuItem("AB", 100, {
      combo: [
        { size_id: a.size, quantity: 1 },
        { size_id: b.size, quantity: 1 },
      ],
    });
    expect((await left(combo)).left).toBe(2);
  });

  it("counts takeout packaging only for takeout", async () => {
    const item = await menuItem("Meal", 100);
    await recipe(item, [
      { ingredient_id: await ingredient("Rice", 1), quantity: 0.2 },
      { ingredient_id: await ingredient("Box", 2), quantity: 1, takeout_only: true },
    ]);
    const row = await left(item);
    expect([row.left, row.leftTakeout]).toEqual([5, 2]);
  });

  it("shows no number without a recipe or counted stock", async () => {
    const plain = await menuItem("Halo", 50);
    const uncounted = await meal(await ingredient("Rice"), 0.2);
    expect((await left(plain)).left).toBeNull();
    expect((await left(uncounted)).left).toBeNull();
  });

  it("still lets an order be cut down after the stock is gone", async () => {
    const item = await meal(await ingredient("Rice", 0.4), 0.2);
    const lines = [serving(item), serving(item)];
    const id = await order(lines);
    await send(await order([serving(item)]));
    await expect(order([], { id, remove: [lines[0]!.id] })).resolves.toBeDefined();
  });
});

describe("free item chosen on the loyalty card", () => {
  interface CardView {
    id: string;
    stamps: number;
    rewardChoices: { sizeId: string; name: string }[];
    claim: string | null;
  }
  interface Claim {
    id: string;
    member: string;
    item: string;
  }
  let phone = 9170000000;

  const customer = async <T = null>(sql: string, params: unknown[]) =>
    (await runAs<{ result: T }>(db, "anonymous", `select ${sql} as result`, params))[0]!.result;
  const view_card = (card: string) => customer<CardView>("public.loyalty_card($1)", [card]);
  const claim = (card: string, size: string) =>
    customer("public.loyalty_claim($1,$2)", [card, size]);
  const claims = () => call<Claim[]>("cashier", "loyalty_claims_list", BRUNCH);
  const accept = (id: string, order: string, type = "takeout", table = "") =>
    call("cashier", "loyalty_claim_accept", id, order, type, table);

  /** A dish that may be free, and a customer whose card needs `needed` stamps and has one. */
  async function setup(needed = 1) {
    const rice = await ingredient("Rice", 1);
    const item = await menuItem("Bangsilog", 100);
    await recipe(item, [{ ingredient_id: rice, quantity: 0.2 }]);
    const token = await call<string>("manager", "loyalty_save", BRUNCH, true, 0, needed, [
      item.size,
    ]);
    const card = randomUUID();
    phone += 1;
    await customer("public.loyalty_join($1,$2,'Maria',$3,true,false)", [token, card, `0${phone}`]);
    const first = await order([serving(item)]);
    await pay(first, 100);
    await call("cashier", "loyalty_attach", first, (await view_card(card)).id);
    return { rice, item, card };
  }

  it("needs a full card and an item from the list", async () => {
    const { item, card } = await setup(2);
    await expect(claim(card, item.size)).rejects.toThrow("not_enough_stamps");
    const other = await menuItem("Adobo", 90);
    await call("manager", "loyalty_save", BRUNCH, true, 0, 1, [item.size]);
    await expect(claim(card, other.size)).rejects.toThrow("reward_not_on_order");
  });

  it("reaches the cashier, costs nothing and takes the stock", async () => {
    const { rice, item, card } = await setup();
    expect((await view_card(card)).rewardChoices).toEqual([
      { sizeId: item.size, name: "Bangsilog" },
    ]);
    await claim(card, item.size);
    await claim(card, item.size);
    expect((await view_card(card)).claim).toBe("Bangsilog");
    const waiting = await claims();
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({ member: "Maria", item: "Bangsilog" });
    expect(await onHand(rice)).toBe(0.8);

    const id = randomUUID();
    await accept(waiting[0]!.id, id);
    expect((await view(id)).lines).toMatchObject([{ price: 0, regularPrice: 0 }]);
    expect(await onHand(rice)).toBe(0.6);
    expect(await view_card(card)).toMatchObject({ stamps: 0, claim: null });
    expect(await claims()).toEqual([]);
    await expect(accept(waiting[0]!.id, randomUUID())).rejects.toThrow("already_reviewed");
    await pay(id, 0);
    expect((await view(id)).status).toBe("paid");
  });

  it("joins an open order only when nothing on it is still unsent", async () => {
    const { item, card } = await setup();
    await claim(card, item.size);
    const [waiting] = await claims();
    const open = await order([serving(item)]);
    await expect(accept(waiting!.id, open, "dine_in", "4")).rejects.toThrow("send_first");
    await send(open);
    await accept(waiting!.id, open, "dine_in", "4");
    expect((await view(open)).lines.map((line) => line.price)).toEqual([100, 0]);
  });

  it("keeps the stamps when the cashier refuses or the customer cancels", async () => {
    const { item, card } = await setup();
    await claim(card, item.size);
    await call("cashier", "loyalty_claim_reject", (await claims())[0]!.id);
    expect(await view_card(card)).toMatchObject({ stamps: 1, claim: null });
    await claim(card, item.size);
    await customer("public.loyalty_claim_cancel($1)", [card]);
    expect(await claims()).toEqual([]);
  });
});

describe("daily cash check", () => {
  interface DayCheck {
    lines: { method: string; expected: number; actual: number | null; reason: string | null }[];
    checkedBy: string | null;
    changed: boolean;
    history: { date: string; difference: number; by: string; changed: boolean }[];
  }
  let today: string;
  const dayCheck = (date = today) => call<DayCheck>("manager", "pos_day_check", BRUNCH, date);
  const save = (
    counted: Partial<Record<string, number>>,
    options: { reason?: string; date?: string; expected?: Partial<Record<string, number>> } = {},
    person: Person = "manager",
  ) =>
    dayCheck().then(({ lines }) =>
      call(
        person,
        "save_pos_day_check",
        BRUNCH,
        options.date ?? today,
        lines.map((line) => ({
          method: line.method,
          expected: options.expected?.[line.method] ?? line.expected,
          actual: counted[line.method] ?? line.expected,
          reason: options.reason ?? null,
        })),
      ),
    );

  /** One cash sale of 100, one GCash sale of 100, and 30 taken out of the drawer. */
  beforeEach(async () => {
    const [row] = await rows<{ d: string }>("select public.manila_today()::text as d");
    today = row!.d;
    const item = await menuItem("Lugaw", 100);
    await pay(await order([serving(item)]), 100);
    await pay(await order([serving(item)]), null, [], "gcash", "GC123");
    const [shift] = await rows<{ id: string }>(
      "select id from public.pos_shifts where branch_id = $1 and closed_at is null",
      [BRUNCH],
    );
    await call("cashier", "add_pos_cash_out", randomUUID(), shift!.id, 30, "Ice");
  });
  beforeEach(() => db.exec("delete from public.pos_day_checks"));

  it("works out what each way of paying should hold", async () => {
    const check = await dayCheck();
    expect(check.lines.map((line) => [line.method, line.expected, line.actual])).toEqual([
      ["cash", 70, null],
      ["gcash", 100, null],
      ["maya", 0, null],
      ["qrph", 0, null],
      ["card", 0, null],
    ]);
    expect(check.history).toEqual([]);
  });

  it("asks why when the money does not match, and remembers who checked", async () => {
    await expect(save({ cash: 60 })).rejects.toThrow("reason_required");
    await save({ cash: 60 }, { reason: "Wrong change" });
    const check = await dayCheck();
    expect(check.lines[0]).toMatchObject({ actual: 60, reason: "Wrong change" });
    expect(check.lines[1]).toMatchObject({ actual: 100, reason: null });
    expect(check.history).toMatchObject([{ date: today, difference: -10, changed: false }]);
    expect(check.checkedBy).toBeTruthy();
  });

  it("keeps every save, shows the newest and notices later sales", async () => {
    await save({});
    await save({ cash: 75 }, { reason: "Found a coin" });
    const [count] = await rows<{ n: number }>(
      "select count(distinct saved_at)::int as n from public.pos_day_checks",
    );
    expect(count!.n).toBe(2);
    expect((await dayCheck()).history).toMatchObject([{ difference: 5, changed: false }]);
    await pay(await order([serving(await menuItem("Goto", 50))]), 50);
    expect(await dayCheck()).toMatchObject({ changed: true, history: [{ changed: true }] });
  });

  it("refuses old totals, future days and the cashier", async () => {
    await expect(save({}, { expected: { cash: 1 } })).rejects.toThrow("totals_changed");
    await expect(save({}, { date: "2999-01-01" })).rejects.toThrow("invalid_date");
    await expect(save({}, {}, "cashier")).rejects.toThrow();
    await expect(call("cashier", "pos_day_check", BRUNCH, today)).rejects.toThrow();
  });
});

describe("staff meals", () => {
  interface Report {
    total: number;
    entries: {
      id: string;
      kind: string;
      who: string;
      items: string[];
      cost: number;
      cancelled: boolean;
    }[];
  }
  let today: string;
  let rice: string;
  let item: Item;
  const report = () => call<Report>("manager", "staff_meal_report", BRUNCH, today);
  const record = (
    person: Person,
    kind: string,
    lines: unknown[] = [],
    amount: number | null = null,
    id: string = randomUUID(),
  ) => call(person, "record_staff_meal", id, BRUNCH, kind, "All staff", lines, amount, "cash");

  beforeEach(async () => {
    await db.exec(
      "delete from public.staff_meals; delete from public.staff_meal_limits; delete from public.expenses",
    );
    const [row] = await rows<{ d: string }>("select public.manila_today()::text as d");
    today = row!.d;
    rice = await ingredient("Rice", 10); // 50 pesos a kilo
    item = await menuItem("Lugaw", 100);
    await recipe(item, [{ ingredient_id: rice, quantity: 0.2 }]);
  });

  it("takes the recipe from stock for a dish from the menu, once", async () => {
    const id = randomUUID();
    await record("cashier", "menu", [{ size_id: item.size, quantity: 3 }], null, id);
    await record("cashier", "menu", [{ size_id: item.size, quantity: 3 }], null, id);
    expect(await onHand(rice)).toBe(9.4);
    expect(await report()).toMatchObject({
      total: 30,
      entries: [
        { kind: "menu", who: "All staff", items: ["3 x Lugaw"], cost: 30, cancelled: false },
      ],
    });
  });

  it("lets the cook type what was used, in any unit of the ingredient", async () => {
    await record("kitchen", "ingredients", [{ ingredient_id: rice, quantity: 500, unit: "g" }]);
    expect(await onHand(rice)).toBe(9.5);
    expect((await report()).entries).toMatchObject([{ items: ["500 g Rice"], cost: 25 }]);
    await expect(
      record("kitchen", "ingredients", [{ ingredient_id: rice, quantity: 100, unit: "kg" }]),
    ).rejects.toThrow("not_enough_stock");
    expect(await onHand(rice)).toBe(9.5);
  });

  it("records money spent as an expense and leaves the stock alone", async () => {
    await record("kitchen", "money", [], 300);
    expect(await onHand(rice)).toBe(10);
    expect(await rows("select amount::float as amount, note from public.expenses")).toEqual([
      { amount: 300, note: "Staff meal: All staff" },
    ]);
    expect((await report()).total).toBe(300);
  });

  it("puts everything back when the manager cancels it", async () => {
    await record("cashier", "menu", [{ size_id: item.size, quantity: 1 }]);
    await record("cashier", "money", [], 100);
    for (const entry of (await report()).entries) {
      await call("manager", "cancel_staff_meal", entry.id);
    }
    expect(await onHand(rice)).toBe(10);
    expect(await report()).toMatchObject({ total: 0 });
    expect((await report()).entries.every((entry) => entry.cancelled)).toBe(true);
    expect(await rows("select 1 from public.expenses where cancelled_at is null")).toEqual([]);
  });

  it("keeps costs and cancelling for the manager, and refuses other roles", async () => {
    await record("cashier", "money", [], 100);
    const options = await call<{ today: Record<string, unknown>[] }>(
      "kitchen",
      "staff_meal_options",
      BRUNCH,
    );
    expect(options.today).toHaveLength(1);
    expect(options.today[0]).not.toHaveProperty("cost");
    await expect(call("cashier", "staff_meal_report", BRUNCH, today)).rejects.toThrow();
    const [entry] = (await report()).entries;
    await expect(call("kitchen", "cancel_staff_meal", entry!.id)).rejects.toThrow();
    await expect(record("custodian", "money", [], 100)).rejects.toThrow("not_allowed");
    const plain = await menuItem("Goto", 60);
    await expect(record("cashier", "menu", [{ size_id: plain.size, quantity: 1 }])).rejects.toThrow(
      "no_recipe",
    );
  });

  it("warns everyone when the day goes over the limit, without blocking", async () => {
    const options = () => call<{ overLimit: boolean }>("kitchen", "staff_meal_options", BRUNCH);
    await record("cashier", "money", [], 300);
    expect((await options()).overLimit).toBe(false);
    await expect(call("cashier", "set_staff_meal_limit", BRUNCH, 100)).rejects.toThrow();
    await expect(call("manager", "set_staff_meal_limit", BRUNCH, -1)).rejects.toThrow(
      "invalid_input",
    );

    await call("manager", "set_staff_meal_limit", BRUNCH, 400);
    await record("kitchen", "menu", [{ size_id: item.size, quantity: 10 }]); // 100 pesos of rice
    expect((await options()).overLimit).toBe(false); // exactly the limit
    await record("kitchen", "money", [], 0.5);
    expect((await options()).overLimit).toBe(true);
    expect(await report()).toMatchObject({ day: 400.5, limit: 400 });

    await call("manager", "set_staff_meal_limit", BRUNCH, 0);
    expect((await options()).overLimit).toBe(false);
    expect(await report()).toMatchObject({ limit: 0 });
  });
});

describe("wastage", () => {
  interface Report {
    total: number;
    day: number;
    byReason: { reason: string; cost: number }[];
    top: { name: string; cost: number }[];
    entries: { id: string; items: string[]; cost: number; cancelled: boolean; reason: string }[];
  }
  let today: string;
  let rice: string;
  let item: Item;
  const report = () => call<Report>("manager", "wastage_report", BRUNCH, today);
  const record = (
    person: Person,
    kind: string,
    lines: unknown[],
    reason = "spoiled",
    id: string = randomUUID(),
  ) => call(person, "record_wastage", id, BRUNCH, kind, reason, null, lines, null);

  beforeEach(async () => {
    await db.exec("delete from public.wastage_entries");
    const [row] = await rows<{ d: string }>("select public.manila_today()::text as d");
    today = row!.d;
    rice = await ingredient("Rice", 10); // 50 pesos a kilo
    item = await menuItem("Lugaw", 100);
    await recipe(item, [{ ingredient_id: rice, quantity: 0.2 }]);
  });

  it("takes the food out of stock as wastage, once, and prices it", async () => {
    const id = randomUUID();
    await record("kitchen", "menu", [{ size_id: item.size, quantity: 2 }], "burnt", id);
    await record("kitchen", "menu", [{ size_id: item.size, quantity: 2 }], "burnt", id);
    await record("custodian", "ingredients", [{ ingredient_id: rice, quantity: 600, unit: "g" }]);
    expect(await onHand(rice)).toBe(9);
    expect(
      await rows("select distinct type from public.stock_movements where quantity < 0"),
    ).toEqual([{ type: "wastage" }]);
    expect(await report()).toMatchObject({
      total: 50,
      day: 50,
      byReason: [
        { reason: "spoiled", cost: 30 },
        { reason: "burnt", cost: 20 },
      ],
      top: [{ name: "Rice", cost: 50 }],
    });
  });

  it("refuses more than the stock, an unknown reason and other roles", async () => {
    await expect(
      record("kitchen", "ingredients", [{ ingredient_id: rice, quantity: 11, unit: "kg" }]),
    ).rejects.toThrow("not_enough_stock");
    const lines = [{ size_id: item.size, quantity: 1 }];
    await expect(record("kitchen", "menu", lines, "eaten")).rejects.toThrow("invalid_input");
    await expect(record("cashier", "menu", lines)).rejects.toThrow("not_allowed");
    await expect(call("kitchen", "wastage_report", BRUNCH, today)).rejects.toThrow();
    expect(await onHand(rice)).toBe(10);
  });

  it("lists today's entries without costs and lets the manager cancel one", async () => {
    await record("kitchen", "menu", [{ size_id: item.size, quantity: 5 }]);
    const options = await call<{ today: Record<string, unknown>[] }>(
      "kitchen",
      "wastage_options",
      BRUNCH,
    );
    expect(options.today).toHaveLength(1);
    expect(options.today[0]).not.toHaveProperty("cost");
    const [entry] = (await report()).entries;
    await expect(call("kitchen", "cancel_wastage", entry!.id)).rejects.toThrow();
    await call("manager", "cancel_wastage", entry!.id);
    expect(await onHand(rice)).toBe(10);
    expect(await report()).toMatchObject({ total: 0, byReason: [], top: [] });
    expect((await report()).entries).toMatchObject([{ cancelled: true }]);
  });
});

describe("order note", () => {
  it("keeps the cashier's note and shows it to the kitchen", async () => {
    const item = await menuItem("Meal", 100);
    const id = await order([serving(item)]);
    const read = () => call<string | null>("cashier", "pos_order_note", id);
    expect(await read()).toBeNull();
    await call("cashier", "set_pos_order_note", id, "  No onions, birthday table ");
    expect(await read()).toBe("No onions, birthday table");
    await send(id);
    const board = await call<{ tickets: { note: string | null }[] }>(
      "kitchen",
      "kitchen_board",
      BRUNCH,
    );
    expect(board.tickets[0]!.note).toBe("No onions, birthday table");
    await call("cashier", "set_pos_order_note", id, "   ");
    expect(await read()).toBeNull();
    await expect(call("cashier", "set_pos_order_note", id, "x".repeat(201))).rejects.toThrow(
      "note_too_long",
    );
    await expect(call("kitchen", "set_pos_order_note", id, "Hi")).rejects.toThrow("not_allowed");
  });
});

describe("category layout", () => {
  it("lets a manager arrange the categories for everyone in the branch", async () => {
    const read = (person: "cashier" | "manager") =>
      call<unknown[]>(person, "pos_category_layout", BRUNCH);
    const save = (person: "cashier" | "manager", layout: unknown) =>
      call(person, "set_pos_category_layout", BRUNCH, JSON.stringify(layout));
    expect(await read("cashier")).toEqual([]);
    const layout = [
      { name: "Milk Tea", hidden: false },
      { name: "Rice", hidden: true },
    ];
    await save("manager", layout);
    expect(await read("cashier")).toEqual(layout);
    await expect(save("cashier", [])).rejects.toThrow("not_allowed");
    await expect(save("manager", { name: "x" })).rejects.toThrow("invalid_layout");
    await save("manager", []);
    expect(await read("cashier")).toEqual([]);
  });
});
