// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, RESTAURANT, runAs, type Person } from "./database";

/** Bundles whose flavor the customer chooses. */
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
    delete from public.pos_requests; delete from public.pos_sold_out; delete from public.pos_settings;
    delete from public.pos_cancellations; delete from public.pos_warnings;
    delete from public.pos_order_lines; delete from public.pos_orders;
    delete from public.menu_price_lines; delete from public.menu_price_requests;
    delete from public.recipe_lines; delete from public.recipe_versions; delete from public.recipes;
    delete from public.menu_combo_choices; delete from public.menu_combo_items; delete from public.menu_item_branches;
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

const runAnonymous = async (name: string, ...args: unknown[]) => {
  const sql = `select public.${name}($1, $2, $3, $4)`;
  await db.transaction(async (tx) => {
    await tx.exec("set local role anon");
    await tx.query(
      sql,
      args.map((arg) => (Array.isArray(arg) ? JSON.stringify(arg) : arg)),
    );
  });
};

/** A bundle of one rice and two wing picks, six pieces each, from two flavors. */
async function bundle(stock: { buffalo: number; garlic: number } = { buffalo: 24, garlic: 24 }) {
  const ids = {
    rice: await ingredient("Rice", 10),
    buffalo: await ingredient("Buffalo sauce", stock.buffalo),
    garlic: await ingredient("Garlic sauce", stock.garlic),
  };
  const rice = await menuItem("Rice", 40);
  const buffalo = await menuItem("Buffalo wings", 10);
  const garlic = await menuItem("Garlic wings", 12);
  await recipe(rice, [{ ingredient_id: ids.rice, quantity: 1 }]);
  await recipe(buffalo, [{ ingredient_id: ids.buffalo, quantity: 1 }]);
  await recipe(garlic, [{ ingredient_id: ids.garlic, quantity: 1 }]);
  const item = { id: randomUUID(), size: randomUUID() };
  const details = {
    restaurant_id: RESTAURANT,
    kind: "combo",
    category_id: category,
    name: "Family Favorites",
    dine_in: true,
    takeout: true,
    choices: [
      { label: "Wings flavor", picks: 2, per_pick: 6, size_ids: [buffalo.size, garlic.size] },
    ],
  };
  await call(
    "owner",
    "save_menu_item",
    item.id,
    details,
    [{ id: item.size, name: "Regular" }],
    [{ branch_id: BRUNCH, status: "active" }],
    "{}",
    [{ size_id: rice.size, quantity: 1 }],
  );
  await setPrice(item, 150);
  const [choice] = await rows<{ id: string }>("select id from public.menu_combo_choices");
  return { item, details, ids, rice, buffalo, garlic, choice: choice!.id };
}
type Bundle = Awaited<ReturnType<typeof bundle>>;

const pick = (made: Bundle, ...flavors: Item[]) => ({
  ...serving(made.item),
  choices: flavors.map((flavor) => ({ choice_id: made.choice, size_id: flavor.size })),
});

interface MenuDish {
  sizeId: string;
  left: number | null;
  regularPrice: number | null;
  choices: {
    label: string;
    picks: number;
    options: { sizeId: string; name: string; soldOut: boolean }[];
  }[];
}
const onMenu = async (made: Bundle) =>
  (await call<MenuDish[]>("cashier", "pos_menu", BRUNCH)).find(
    (dish) => dish.sizeId === made.item.size,
  )!;

describe("bundle with a flavor choice", () => {
  it("shows the flavors on the menu, with the normal total from the cheapest ones", async () => {
    const made = await bundle();
    const dish = await onMenu(made);
    expect(dish.choices).toMatchObject([
      {
        label: "Wings flavor",
        picks: 2,
        options: [
          { name: "Buffalo wings", soldOut: false },
          { name: "Garlic wings", soldOut: false },
        ],
      },
    ]);
    // 1 rice at 40 and 12 wings at 10.
    expect(dish.regularPrice).toBe(160);
  });

  it("will not take the order until every flavor is picked from the list", async () => {
    const made = await bundle();
    await expect(order([serving(made.item)])).rejects.toThrow("choose_flavor");
    await expect(order([pick(made, made.buffalo)])).rejects.toThrow("choose_flavor");
    await expect(order([pick(made, made.buffalo, made.rice)])).rejects.toThrow("choose_flavor");
  });

  it("takes the chosen flavors off stock and names them on the order and kitchen screen", async () => {
    const made = await bundle();
    const id = await order([pick(made, made.buffalo, made.garlic)]);
    await send(id);
    expect(await onHand(made.ids.buffalo)).toBe(18);
    expect(await onHand(made.ids.garlic)).toBe(18);
    expect(await onHand(made.ids.rice)).toBe(9);
    const seen = await call<{ lines: { choices: string[] }[] }>("cashier", "get_pos_order", id);
    expect(seen.lines[0]!.choices).toEqual(["6 x Buffalo wings", "6 x Garlic wings"]);
    const board = await call<{ tickets: { lines: { parts: string[] }[] }[] }>(
      "kitchen",
      "kitchen_board",
      BRUNCH,
    );
    expect(board.tickets[0]!.lines[0]!.parts).toEqual([
      "6 x Buffalo wings",
      "6 x Garlic wings",
      "1 x Rice",
    ]);
  });

  it("refuses a flavor there is not enough of, and marks it sold out on the menu", async () => {
    const made = await bundle({ buffalo: 6, garlic: 3 });
    await expect(order([pick(made, made.buffalo, made.buffalo)])).rejects.toThrow(
      "not_enough_stock",
    );
    const dish = await onMenu(made);
    expect(dish.choices[0]!.options.map((option) => option.soldOut)).toEqual([false, true]);
    // Only six wings in all: not enough for two picks of six.
    expect(dish.left).toBe(0);
  });

  it("gives no senior discount on a bundle", async () => {
    const made = await bundle();
    const line = pick(made, made.buffalo, made.garlic);
    const id = await order([line]);
    const quote = await call<Quote>("cashier", "quote_pos_order", id, card([line.id]));
    expect(quote).toMatchObject({ total: 150, discount: 0 });
  });

  it("can be changed for a new season, and keeps its flavors when they are not sent", async () => {
    const made = await bundle();
    const save = (details: object) =>
      call(
        "owner",
        "save_menu_item",
        made.item.id,
        details,
        [{ id: made.item.size, name: "Regular" }],
        [{ branch_id: BRUNCH, status: "active" }],
        "{}",
        [{ size_id: made.rice.size, quantity: 2 }],
      );
    const { choices: _old, ...without } = made.details;
    await save(without);
    expect((await onMenu(made)).choices).toHaveLength(1);
    await save({ ...without, choices: [] });
    expect((await onMenu(made)).choices).toEqual([]);
  });

  it("can be made from a dish that was loaded as a single item", async () => {
    const rice = await menuItem("Rice", 40);
    const loaded = await menuItem("Grande Feast", 500);
    await call(
      "owner",
      "save_menu_item",
      loaded.id,
      {
        restaurant_id: RESTAURANT,
        kind: "combo",
        category_id: category,
        name: "Grande Feast",
        dine_in: true,
        takeout: true,
      },
      [{ id: loaded.size, name: "Regular" }],
      [{ branch_id: BRUNCH, status: "active" }],
      "{}",
      [{ size_id: rice.size, quantity: 4 }],
    );
    const [row] = await rows<{ kind: string }>("select kind from public.menu_items where id = $1", [
      loaded.id,
    ]);
    expect(row!.kind).toBe("combo");
  });

  it("asks the customer on their phone for the flavor too", async () => {
    const made = await bundle();
    const token = await call<string>("manager", "set_pos_qr", BRUNCH, true);
    const ask = (choices: object[]) =>
      runAnonymous("public_order", token, randomUUID(), "7", [
        { size_id: made.item.size, quantity: 1, note: "", choices },
      ]);
    await expect(ask([])).rejects.toThrow("choose_flavor");
    await ask(pick(made, made.garlic, made.garlic).choices);
    const waiting = await call<{ id: string; items: string[] }[]>(
      "cashier",
      "pos_requests_list",
      BRUNCH,
    );
    expect(waiting[0]!.items).toEqual(["1 x Family Favorites [12 x Garlic wings]"]);
    const id = await call<string>("cashier", "accept_pos_request", waiting[0]!.id);
    await send(id);
    expect(await onHand(made.ids.garlic)).toBe(12);
  });
});
