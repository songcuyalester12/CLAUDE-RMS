// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, RESTAURANT, runAs, type Person } from "./database";

let db: PGlite;
let location: string;
const ids: Record<string, string> = {};

interface Item {
  name: string;
  status: string;
  onHand: number;
}

async function call<T>(person: Person, name: string, ...args: unknown[]) {
  const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as result`;
  const [row] = await runAs<{ result: T }>(db, person, sql, args);
  return row!.result;
}

const list = async (person: Person, station: string) =>
  (await call<Item[]>(person, "restock_list", BRUNCH, station)).map(
    (item) => `${item.status} ${item.name}`,
  );

const move = (name: string, type: string, quantity: number) =>
  db.query(
    "select public.post_stock_movement($1,$2::public.stock_movement_type,$3,$4,$5,$6,'pcs',$7,'test',$8,null)",
    [
      randomUUID(),
      type,
      BRUNCH,
      location,
      ids[name],
      quantity,
      quantity > 0 ? 10 : null,
      people.owner,
    ],
  );

beforeAll(async () => {
  db = await createTestDatabase();
  location = randomUUID();
  await db.query(
    "insert into public.storage_locations (id, branch_id, name) values ($1,$2,'Store room')",
    [location, BRUNCH],
  );
  let code = 0;
  for (const [name, minimum] of [
    ["Pork", 5],
    ["Softdrinks", 12],
    ["Salt", 0],
    ["Never bought", 0],
  ] as const) {
    ids[name] = randomUUID();
    await db.query(
      "insert into public.ingredients (id, restaurant_id, code, name, category, base_unit, purchase_unit, units_per_purchase) values ($1,$2,$3,$4,'other','pcs','pcs',1)",
      [ids[name], RESTAURANT, `IN-${++code}`, name],
    );
    await db.query(
      "insert into public.ingredient_branches (ingredient_id, branch_id, minimum_stock) values ($1,$2,$3)",
      [ids[name], BRUNCH, minimum],
    );
  }
  await move("Pork", "opening_balance", 20);
  await move("Softdrinks", "opening_balance", 10);
  await move("Salt", "opening_balance", 1);
  await move("Salt", "consumption", -1);
}, 60_000);

it("lists low and finished stock, and never something that was never stocked", async () => {
  // Pork has plenty. Salt has no reorder level but ran out. Everything starts with the kitchen.
  expect(await list("manager", "kitchen")).toEqual(["out Salt", "low Softdrinks"]);
});

it("lets the manager give an item to the cashier and set when to warn", async () => {
  await call("manager", "restock_save", BRUNCH, ids["Softdrinks"], "counter", 12);
  expect(await list("cashier", "counter")).toEqual(["low Softdrinks"]);
  expect(await list("kitchen", "kitchen")).toEqual(["out Salt"]);
  await expect(
    call("cashier", "restock_save", BRUNCH, ids["Softdrinks"], "kitchen", 1),
  ).rejects.toThrow("not_allowed");
  await expect(
    call("manager", "restock_save", BRUNCH, ids["Softdrinks"], "bar", 1),
  ).rejects.toThrow("station_invalid");
  await expect(
    call("manager", "restock_save", BRUNCH, ids["Softdrinks"], "counter", -1),
  ).rejects.toThrow("quantity_required");
});

it("keeps an item until the stock is replenished, then drops it by itself", async () => {
  await move("Softdrinks", "consumption", -10);
  expect(await list("cashier", "counter")).toEqual(["out Softdrinks"]);
  await move("Softdrinks", "adjustment", 24);
  expect(await list("cashier", "counter")).toEqual([]);
});

it("shows each person only their own station", async () => {
  await expect(list("cashier", "kitchen")).rejects.toThrow("not_allowed");
  await expect(list("kitchen", "counter")).rejects.toThrow("not_allowed");
  await expect(call("otherManager", "restock_list", BRUNCH, "kitchen")).rejects.toThrow(
    "not_allowed",
  );
});
