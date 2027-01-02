// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, RESTAURANT, runAs, type Person } from "./database";

/** Choices on a single dish: pork or chicken, flavor, sweetness. */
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

const line = (item: Item, options: string[] = []) => ({
  id: randomUUID(),
  size_id: item.size,
  options,
});

interface MenuDish {
  sizeId: string;
  left: number | null;
  options: { label: string; options: { id: string; name: string; extra: number }[] }[];
}

const dishOnMenu = async (item: Item) =>
  (await call<MenuDish[]>("cashier", "pos_menu", BRUNCH)).find((d) => d.sizeId === item.size)!;

const save = (orderId: string, lines: ReturnType<typeof line>[]) =>
  call("cashier", "save_pos_order", orderId, BRUNCH, "takeout", null, lines, "{}");

async function lomi() {
  const pork = await ingredient(`Pork ${randomUUID()}`, 1);
  const chicken = await ingredient(`Chicken ${randomUUID()}`, 0.4);
  const dish = await menuItem(`Lomi ${randomUUID()}`, 100);
  const ids = { pork: randomUUID(), chicken: randomUUID() };
  await call("owner", "save_menu_options", dish.id, [
    { id: ids.pork, label: "Meat", name: "Pork", extra: 0, ingredientId: pork, quantity: 0.2 },
    {
      id: ids.chicken,
      label: "Meat",
      name: "Chicken",
      extra: 15,
      ingredientId: chicken,
      quantity: 0.2,
    },
  ]);
  return { dish, pork, chicken, ids };
}

describe("choices on a dish", () => {
  it("offers them on the menu and counts what is left from their stock", async () => {
    const { dish } = await lomi();
    const shown = await dishOnMenu(dish);
    expect(shown.options).toMatchObject([
      {
        label: "Meat",
        options: [
          { name: "Pork", extra: 0 },
          { name: "Chicken", extra: 15 },
        ],
      },
    ]);
    // 5 servings of pork and 2 of chicken.
    expect(shown.left).toBe(7);
  });

  it("must be picked, one for each question", async () => {
    const { dish, ids } = await lomi();
    await expect(save(randomUUID(), [line(dish)])).rejects.toThrow("choose_option");
    await expect(save(randomUUID(), [line(dish, [ids.pork, ids.chicken])])).rejects.toThrow(
      "choose_option",
    );
    await expect(save(randomUUID(), [line(dish, [randomUUID()])])).rejects.toThrow("choose_option");
  });

  it("adds the extra price, takes the stock and tells the kitchen", async () => {
    const { dish, chicken, pork, ids } = await lomi();
    const id = randomUUID();
    await save(id, [line(dish, [ids.chicken])]);
    await call("cashier", "send_pos_order", id);
    const saved = await call<{ lines: { price: number; choices: string[]; options: string[] }[] }>(
      "cashier",
      "get_pos_order",
      id,
    );
    expect(saved.lines[0]).toMatchObject({
      price: 115,
      choices: ["Chicken"],
      options: [ids.chicken],
    });
    expect(await onHand(chicken)).toBeCloseTo(0.2);
    expect(await onHand(pork)).toBeCloseTo(1);
    const board = await call<{ tickets: { reference: string; lines: { parts: string[] }[] }[] }>(
      "kitchen",
      "kitchen_board",
      BRUNCH,
    );
    expect(board.tickets.flatMap((t) => t.lines).map((l) => l.parts)).toContainEqual(["Chicken"]);
  });

  it("does not sell more of a choice than there is", async () => {
    const { dish, ids } = await lomi();
    await expect(
      save(
        randomUUID(),
        [1, 2, 3].map(() => line(dish, [ids.chicken])),
      ),
    ).rejects.toThrow("not_enough_stock");
  });

  it("keeps what was sold when the choices are changed later", async () => {
    const { dish, ids } = await lomi();
    const id = randomUUID();
    await save(id, [line(dish, [ids.pork])]);
    await call("owner", "save_menu_options", dish.id, [
      { label: "Sweetness", name: "50%", extra: 0 },
    ]);
    const saved = await call<{ lines: { choices: string[] }[] }>("cashier", "get_pos_order", id);
    expect(saved.lines[0]!.choices).toEqual(["Pork"]);
    const [option] = (await dishOnMenu(dish)).options[0]!.options;
    await save(id, [line(dish, [option!.id])]);
    const after = await call<{ lines: { choices: string[] }[] }>("cashier", "get_pos_order", id);
    // A number alone would not say what it is about.
    expect(after.lines[1]!.choices).toEqual(["Sweetness 50%"]);
  });

  it("can only be set up by someone who manages the menu", async () => {
    const dish = await menuItem(`Coffee ${randomUUID()}`, 50);
    await expect(
      call("cashier", "save_menu_options", dish.id, [{ label: "Sugar", name: "25%", extra: 0 }]),
    ).rejects.toThrow();
    await expect(
      call("owner", "save_menu_options", dish.id, [{ label: "", name: "25%", extra: 0 }]),
    ).rejects.toThrow("options_invalid");
  });

  it("asks the customer who orders from the table too", async () => {
    const { dish, ids } = await lomi();
    const token = await call<string>("owner", "set_pos_qr", BRUNCH, true);
    const ask = (options: string[]) =>
      db.query("select public.public_order($1, $2, $3, $4)", [
        token,
        randomUUID(),
        "5",
        JSON.stringify([{ size_id: dish.size, quantity: 1, options }]),
      ]);
    await expect(ask([])).rejects.toThrow("choose_option");
    await ask([ids.chicken]);
    const [request] = await call<{ id: string; items: string[] }[]>(
      "cashier",
      "pos_requests_list",
      BRUNCH,
    );
    expect(request!.items[0]).toContain("[Chicken]");
    const orderId = await call<string>("cashier", "accept_pos_request", request!.id);
    const saved = await call<{ lines: { choices: string[] }[] }>(
      "cashier",
      "get_pos_order",
      orderId,
    );
    expect(saved.lines[0]!.choices).toEqual(["Chicken"]);
  });

  it("uploads a sale taken without internet with its choice", async () => {
    const { dish, pork, ids } = await lomi();
    const id = randomUUID();
    await call("cashier", "upload_offline_sale", {
      id,
      branchId: BRUNCH,
      orderType: "takeout",
      method: "cash",
      received: 100,
      ref: "A-1",
      lines: [
        {
          id: randomUUID(),
          size_id: dish.size,
          price: 100,
          regular_price: null,
          amount: 100,
          vat: 0,
          applied: "none",
          options: [ids.pork],
        },
      ],
    });
    expect(await onHand(pork)).toBeCloseTo(0.8);
    expect(
      await rows(
        "select 1 from public.pos_warnings where order_id = $1 and kind = 'offline_price'",
        [id],
      ),
    ).toEqual([]);
  });
});
