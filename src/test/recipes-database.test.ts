// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";

import {
  BRUNCH,
  createTestDatabase,
  people,
  RESTAURANT,
  RICARDOS,
  runAs,
  type Person,
} from "./database";

/** Calls the menu, recipe and costing functions as different employees, in a private in-memory database. */
let db: PGlite;
let freezer: string;
let pork: string;
let soy: string;
let rice: string;
let box: string;
let marinade: string;
let category: string;

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());

async function call<T = null>(person: Person | "anonymous", name: string, ...args: unknown[]) {
  const [row] = await runAs<{ result: T }>(
    db,
    person,
    `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(", ")}) as result`,
    args.map((arg) => (typeof arg === "object" && arg !== null ? JSON.stringify(arg) : arg)),
  );
  return row!.result;
}

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

async function stockOf(ingredient: string, branch = BRUNCH) {
  const [row] = await rows<{ quantity: string; value: string }>(
    "select coalesce(sum(quantity), 0) as quantity, coalesce(sum(value), 0) as value from public.stock_movements where ingredient_id = $1 and branch_id = $2",
    [ingredient, branch],
  );
  return { quantity: Number(row!.quantity), value: Number(row!.value) };
}

async function addIngredient(
  name: string,
  kind: string,
  unit: string,
  purchase = unit,
  factor = 1,
  restaurant = RESTAURANT,
) {
  const id = randomUUID();
  await call("owner", "save_ingredient", id, restaurant, name, kind, unit, purchase, factor, []);
  return id;
}

async function addStock(id: string, quantity: number, unit: string, cost: number) {
  const args = [randomUUID(), "opening_balance", BRUNCH, freezer, id, quantity, unit, cost];
  await call("owner", "submit_stock_request", ...args, "Opening stock");
}

interface MenuItem {
  id: string;
  size: string;
  large: string;
}

async function addMenuItem(
  name: string,
  extra: Record<string, unknown> = {},
  combo: { size_id: string; quantity: number }[] = [],
): Promise<MenuItem> {
  const item = { id: randomUUID(), size: randomUUID(), large: randomUUID() };
  await call(
    "owner",
    "save_menu_item",
    item.id,
    {
      restaurant_id: RESTAURANT,
      kind: combo.length ? "combo" : "dish",
      category_id: category,
      name,
      dine_in: true,
      takeout: true,
      ...extra,
    },
    extra["sizes"] === 2
      ? [
          { id: item.size, name: "Regular" },
          { id: item.large, name: "Large" },
        ]
      : [{ id: item.size, name: "Regular" }],
    [{ branch_id: BRUNCH, status: "active" }],
    "{}",
    combo,
  );
  return item;
}

interface Line {
  ingredient_id: string;
  quantity: number;
  unit: string;
  loss_pct?: number;
  is_packaging?: boolean;
  takeout_only?: boolean;
}

interface Saved {
  recipe: string;
  version: string;
  status: string;
}

async function saveRecipe(
  person: Person,
  details: Record<string, unknown>,
  lines: Line[],
  ids: { recipe?: string; version?: string; submit?: boolean } = {},
): Promise<Saved> {
  const recipe = ids.recipe ?? randomUUID();
  const version = ids.version ?? randomUUID();
  const { status } = await call<{ status: string }>(
    person,
    "save_recipe",
    version,
    recipe,
    { restaurant_id: RESTAURANT, name: "Standard", change_note: "Kitchen test", ...details },
    lines,
    ids.submit ?? true,
  );
  return { recipe, version, status };
}

const adoboLines = (): Line[] => [
  { ingredient_id: pork, quantity: 2, unit: "kg" },
  { ingredient_id: soy, quantity: 500, unit: "mL" },
];

/** 10 servings of 250 g. */
const menuDetails = (item: MenuItem, extra: Record<string, unknown> = {}) => ({
  kind: "menu",
  menu_item_id: item.id,
  servings: 10,
  serving_size: 250,
  serving_unit: "g",
  sizes: { [item.size]: 1, [item.large]: 1.5 },
  ...extra,
});

/** 1 kg of pork and 1 L of soy sauce make 4 L of marinade. */
const marinadeBatch = (person: Person = "owner", output = 4) =>
  saveRecipe(
    person,
    { kind: "batch", output_ingredient_id: marinade, output_quantity: output, output_unit: "L" },
    [
      { ingredient_id: pork, quantity: 1, unit: "kg" },
      { ingredient_id: soy, quantity: 1, unit: "L" },
    ],
  );

interface Batch {
  id: string;
  status: string;
}

async function produce(
  person: Person,
  recipe: string,
  options: {
    id?: string;
    actual?: number;
    unit?: string;
    pork?: number;
    batches?: number;
    remarks?: string;
  } = {},
): Promise<Batch> {
  const id = options.id ?? randomUUID();
  const batches = options.batches ?? 1;
  const { status } = await call<{ status: string }>(
    person,
    "record_production",
    id,
    recipe,
    BRUNCH,
    batches,
    options.actual ?? 4 * batches,
    options.unit ?? "L",
    freezer,
    null,
    options.remarks ?? null,
    [
      {
        ingredient_id: pork,
        quantity: options.pork ?? batches,
        unit: "kg",
        storage_location_id: freezer,
      },
      { ingredient_id: soy, quantity: batches, unit: "L", storage_location_id: freezer },
    ],
  );
  return { id, status };
}

interface MenuCost {
  sizeId: string;
  branchId: string;
  price: number | null;
  food: number | null;
  packagingDineIn: number | null;
  packagingTakeout: number | null;
  missing: string[];
  noRecipe: string[];
  estimated: boolean;
}

async function costOf(size: string, person: Person = "owner") {
  const all = await call<MenuCost[]>(person, "list_menu_costs");
  return all.find((row) => row.sizeId === size && row.branchId === BRUNCH)!;
}

beforeEach(async () => {
  db = await createTestDatabase();
  const [place] = await rows<{ id: string }>(
    "select id from public.storage_locations where branch_id = $1 and name = 'Freezer'",
    [BRUNCH],
  );
  freezer = place!.id;
  pork = await addIngredient("Pork", "meat", "kg");
  soy = await addIngredient("Soy sauce", "dry_goods", "L");
  rice = await addIngredient("Rice", "rice", "kg", "sack", 25);
  box = await addIngredient("Takeout box", "packaging", "pcs");
  marinade = await addIngredient("Marinade", "prepared", "L");
  await addStock(pork, 20, "kg", 300);
  await addStock(soy, 10, "L", 80);
  await addStock(rice, 2, "sack", 1250);
  await addStock(box, 100, "pcs", 5);
  category = randomUUID();
  await call("owner", "save_menu_category", category, RESTAURANT, "Rice meals", true);
}, 60_000);

describe("menu", () => {
  it("gives every item a code and lets each branch have its own price", async () => {
    const adobo = await addMenuItem("Adobo", { sizes: 2 });
    await addMenuItem("Sinigang");
    const menu = await call<{ items: { code: string; name: string }[] }>("owner", "list_menu");
    expect(menu.items.map((item) => [item.name, item.code])).toEqual([
      ["Adobo", "MENU-0001"],
      ["Sinigang", "MENU-0002"],
    ]);
    const second = randomUUID();
    await db.query("insert into public.branches (id, restaurant_id, name) values ($1, $2, 'Two')", [
      second,
      RESTAURANT,
    ]);
    const price = (branch: string, amount: number) =>
      call("owner", "request_menu_prices", randomUUID(), adobo.id, branch, "Start", [
        { size_id: adobo.size, price: amount },
      ]);
    await price(BRUNCH, 180);
    await price(second, 210);
    const all = await call<MenuCost[]>("owner", "list_menu_costs");
    expect(
      all
        .filter((row) => row.sizeId === adobo.size)
        .map((row) => row.price)
        .sort(),
    ).toEqual([180, 210]);
  });

  it("keeps the old price until someone else approves the new one", async () => {
    const adobo = await addMenuItem("Adobo");
    const ask = (person: Person, price: number, id = randomUUID()) =>
      call<{ status: string }>(
        person,
        "request_menu_prices",
        id,
        adobo.id,
        BRUNCH,
        "Pork costs more",
        [{ size_id: adobo.size, price }],
      );
    expect((await ask("owner", 180)).status).toBe("approved");
    const id = randomUUID();
    expect((await ask("manager", 195, id)).status).toBe("pending");
    expect((await ask("manager", 195, id)).status).toBe("pending");
    expect((await costOf(adobo.size)).price).toBe(180);
    await expect(call("manager", "review_menu_prices", id, true, null)).rejects.toThrow(
      "own_request",
    );
    await expect(call("administrator", "review_menu_prices", id, true, null)).rejects.toThrow(
      "not_allowed",
    );
    await call("secondManager", "review_menu_prices", id, true, null);
    expect((await costOf(adobo.size)).price).toBe(195);
    await expect(call("secondManager", "review_menu_prices", id, true, null)).rejects.toThrow(
      "already_reviewed",
    );
    const log = await rows<{ new_values: { selling_prices: string[] } }>(
      "select new_values from public.audit_logs where entity = 'menu_price' and action = 'approved' order by id desc limit 1",
    );
    expect(log[0]!.new_values.selling_prices).toEqual(["Adobo: ₱180.00 to ₱195.00"]);
  });

  it("adds up a combo and refuses a combo inside a combo", async () => {
    const adobo = await addMenuItem("Adobo");
    await saveRecipe("owner", menuDetails(adobo), adoboLines());
    const combo = await addMenuItem("Family set", {}, [{ size_id: adobo.size, quantity: 3 }]);
    // 2 kg at 300 and 0.5 L at 80 is 640 for 10 servings.
    expect((await costOf(adobo.size)).food).toBeCloseTo(64, 6);
    expect((await costOf(combo.size)).food).toBeCloseTo(192, 6);
    await expect(
      addMenuItem("Big set", {}, [{ size_id: combo.size, quantity: 1 }]),
    ).rejects.toThrow("combo_item");
  });
});

describe("recipe costs", () => {
  it("converts units, adds preparation loss and keeps packaging apart", async () => {
    const adobo = await addMenuItem("Adobo", { sizes: 2 });
    await saveRecipe("owner", menuDetails(adobo), [
      // 1,600 g after trimming 20% away is 2 kg from stock.
      { ingredient_id: pork, quantity: 1600, unit: "g", loss_pct: 20 },
      { ingredient_id: soy, quantity: 500, unit: "mL" },
      { ingredient_id: rice, quantity: 0.04, unit: "sack" },
      { ingredient_id: box, quantity: 1, unit: "pcs", is_packaging: true, takeout_only: true },
    ]);
    const lines = await rows<{ base_quantity: string }>(
      "select base_quantity from public.recipe_lines order by position",
    );
    expect(lines.map((line) => Number(line.base_quantity))).toEqual([2, 0.5, 1, 1]);
    const regular = await costOf(adobo.size);
    // 600 pork, 40 soy sauce and 50 rice for 10 servings.
    expect(regular.food).toBeCloseTo(69, 6);
    expect([regular.packagingDineIn, regular.packagingTakeout]).toEqual([0, 5]);
    const large = await costOf(adobo.large);
    expect(large.food).toBeCloseTo(103.5, 6);
    expect(large.packagingTakeout).toBe(5);
  });

  it("follows the weighted average cost, but keeps the cost on the day of approval", async () => {
    const adobo = await addMenuItem("Adobo");
    const { recipe } = await saveRecipe("owner", menuDetails(adobo), adoboLines());
    // 20 kg at 300 and 20 kg at 400 average 350.
    await db.transaction(async (tx) => {
      await tx.query("select set_config('test.uid', $1, true)", [people.owner]);
      await tx.query(
        "select public.post_stock_movement('receipt:test:1', 'receiving', $1, $2, $3, 20, 'kg', 400, 'Delivery', $4, null)",
        [BRUNCH, freezer, pork, people.owner],
      );
    });
    expect((await costOf(adobo.size)).food).toBeCloseTo((2 * 350 + 40) / 10, 6);
    const record = await call<{
      versions: { costWhenApproved: { branchId: string; food: number }[] }[];
    }>("owner", "get_recipe", recipe);
    expect(
      record.versions[0]!.costWhenApproved.find((row) => row.branchId === BRUNCH)!.food,
    ).toBeCloseTo(64, 6);
    await expect(rows("update public.recipe_cost_snapshots set food_cost = 1")).rejects.toThrow(
      "ledger_is_permanent",
    );
  });

  it("reports a missing cost instead of treating the ingredient as free", async () => {
    const vinegar = await addIngredient("Vinegar", "dry_goods", "L");
    const adobo = await addMenuItem("Adobo");
    await saveRecipe("owner", menuDetails(adobo), [
      ...adoboLines(),
      { ingredient_id: vinegar, quantity: 1, unit: "L" },
    ]);
    expect(await costOf(adobo.size)).toMatchObject({ food: null, missing: ["Vinegar"] });
    const plain = await addMenuItem("Plain");
    expect(await costOf(plain.size)).toMatchObject({ food: null, noRecipe: ["Plain"] });
  });

  it("costs a prepared item from its recipe until a batch is in stock", async () => {
    await marinadeBatch();
    const ribs = await addMenuItem("Ribs");
    await saveRecipe("owner", menuDetails(ribs), [
      { ingredient_id: marinade, quantity: 2, unit: "L" },
    ]);
    // 380 for 4 L is 95 per liter; 2 L for 10 servings.
    expect(await costOf(ribs.size)).toMatchObject({ food: 19, estimated: true });
    await call(
      "owner",
      "set_ingredient_cost",
      randomUUID(),
      BRUNCH,
      pork,
      400,
      "kg",
      "Market price",
    );
    expect((await costOf(ribs.size)).food).toBeCloseTo(24, 6);
  });
});

describe("recipe versions and approval", () => {
  it("uses the approved version until a revision is approved by someone else", async () => {
    const adobo = await addMenuItem("Adobo");
    const first = await saveRecipe("owner", menuDetails(adobo), adoboLines());
    const change = { recipe: first.recipe };
    const second = await saveRecipe(
      "manager",
      menuDetails(adobo, { servings: 8 }),
      adoboLines(),
      change,
    );
    expect(second.status).toBe("pending");
    expect((await costOf(adobo.size)).food).toBeCloseTo(64, 6);
    await expect(call("manager", "review_recipe", second.version, true, null)).rejects.toThrow(
      "own_request",
    );
    await expect(
      call("administrator", "review_recipe", second.version, true, null),
    ).rejects.toThrow("not_allowed");
    await expect(
      saveRecipe("secondManager", menuDetails(adobo), adoboLines(), change),
    ).rejects.toThrow("recipe_open");
    await call("secondManager", "review_recipe", second.version, true, null);
    expect((await costOf(adobo.size)).food).toBeCloseTo(80, 6);
    const versions = await rows<{ version: number; status: string; servings: string }>(
      "select version, status, servings from public.recipe_versions order by version",
    );
    expect(versions.map((row) => [row.version, row.status, Number(row.servings)])).toEqual([
      [1, "replaced", 10],
      [2, "approved", 8],
    ]);
    await expect(rows("update public.recipe_lines set quantity = 1")).rejects.toThrow(
      "ledger_is_permanent",
    );
    await expect(
      rows("update public.recipe_versions set servings = 1 where version = 1"),
    ).rejects.toThrow("ledger_is_permanent");
    await expect(rows("delete from public.recipe_versions")).rejects.toThrow("ledger_is_permanent");
  });

  it("keeps drafts out of use and requires a reason for a revision", async () => {
    const adobo = await addMenuItem("Adobo");
    const draft = await saveRecipe("manager", menuDetails(adobo), adoboLines(), { submit: false });
    expect(draft.status).toBe("draft");
    expect((await costOf(adobo.size)).noRecipe).toEqual(["Adobo"]);
    expect(await call<unknown[]>("kitchen", "list_recipes")).toEqual([]);
    await saveRecipe("owner", menuDetails(adobo), adoboLines(), draft);
    await expect(
      saveRecipe("owner", menuDetails(adobo, { change_note: "" }), adoboLines(), {
        recipe: draft.recipe,
      }),
    ).rejects.toThrow("reason_required");
  });

  it("refuses recipes that end up needing themselves", async () => {
    const sauce = await addIngredient("Sauce", "prepared", "L");
    const batch = (output: string, uses: string, person: Person = "owner") =>
      saveRecipe(
        person,
        { kind: "batch", output_ingredient_id: output, output_quantity: 1, output_unit: "L" },
        [{ ingredient_id: uses, quantity: 1, unit: "L" }],
      );
    await expect(batch(sauce, sauce)).rejects.toThrow("recipe_loop");
    // Neither is approved yet, so only the second approval can see the circle.
    const one = await batch(sauce, marinade, "manager");
    const two = await batch(marinade, sauce, "manager");
    await call("owner", "review_recipe", one.version, true, null);
    await expect(call("owner", "review_recipe", two.version, true, null)).rejects.toThrow(
      "recipe_loop",
    );
  });

  it("protects ingredients that approved recipes need", async () => {
    const adobo = await addMenuItem("Adobo");
    const salt = await addIngredient("Salt", "spices", "g");
    await saveRecipe("owner", menuDetails(adobo), [
      ...adoboLines(),
      { ingredient_id: salt, quantity: 5, unit: "g" },
    ]);
    await expect(call("owner", "set_ingredient_active", salt, false)).rejects.toThrow(
      "ingredient_in_recipe",
    );
    await expect(
      call("owner", "save_ingredient", salt, RESTAURANT, "Salt", "spices", "pcs", "pcs", 1, []),
    ).rejects.toThrow("base_unit_locked");
  });
});

describe("batches", () => {
  it("moves the ingredients' exact cost into the finished item", async () => {
    const { recipe } = await marinadeBatch();
    expect((await produce("kitchen", recipe, { actual: 3900, unit: "mL" })).status).toBe("posted");
    expect(await stockOf(pork)).toEqual({ quantity: 19, value: 5700 });
    expect(await stockOf(soy)).toEqual({ quantity: 9, value: 720 });
    // 300 of pork and 80 of soy sauce became 3.9 L.
    expect(await stockOf(marinade)).toEqual({ quantity: 3.9, value: 380 });
    const [batch] = await rows<{ yield: string; cost: string; movements: string }>(
      "select actual_quantity / expected_quantity * 100 as yield, input_cost / actual_quantity as cost, (select count(*) from public.stock_movements where source_key like 'production:%') as movements from public.production_batches",
    );
    expect(Number(batch!.yield)).toBeCloseTo(97.5, 6);
    expect(Number(batch!.cost)).toBeCloseTo(97.4359, 4);
    expect(Number(batch!.movements)).toBe(3);
  });

  it("records one batch once, however often it is sent", async () => {
    const { recipe } = await marinadeBatch();
    const id = randomUUID();
    await produce("kitchen", recipe, { id });
    await produce("kitchen", recipe, { id });
    expect((await stockOf(pork)).quantity).toBe(19);
    expect((await stockOf(marinade)).quantity).toBe(4);
  });

  it("holds a batch that differs from its recipe until someone else approves it", async () => {
    const { recipe } = await marinadeBatch();
    await expect(produce("kitchen", recipe, { actual: 3 })).rejects.toThrow("reason_required");
    const low = await produce("manager", recipe, { actual: 3, pork: 1.5, remarks: "Spilled" });
    expect(low.status).toBe("pending");
    expect((await stockOf(pork)).quantity).toBe(20);
    const [saved] = await rows<{ issues: { code: string }[] }>(
      "select issues from public.production_batches",
    );
    expect(saved!.issues.map((issue) => issue.code)).toEqual(["yield", "used"]);
    await expect(call("manager", "review_production", low.id, true, null)).rejects.toThrow(
      "own_request",
    );
    await expect(call("kitchen", "review_production", low.id, true, null)).rejects.toThrow(
      "not_allowed",
    );
    await call("secondManager", "review_production", low.id, true, null);
    expect((await stockOf(pork)).quantity).toBe(18.5);
    expect((await stockOf(marinade)).quantity).toBe(3);
    await expect(call("secondManager", "review_production", low.id, true, null)).rejects.toThrow(
      "already_reviewed",
    );
  });

  it("follows the owner's rule for when batches need approval", async () => {
    const { recipe } = await marinadeBatch();
    await runAs(
      db,
      "owner",
      "update public.restaurant_settings set production_rule = 'always' where restaurant_id = $1",
      [RESTAURANT],
    );
    expect((await produce("kitchen", recipe)).status).toBe("pending");
    await runAs(
      db,
      "owner",
      "update public.restaurant_settings set production_rule = 'never' where restaurant_id = $1",
      [RESTAURANT],
    );
    expect((await produce("kitchen", recipe, { actual: 2, remarks: "Spilled" })).status).toBe(
      "posted",
    );
  });

  it("changes nothing when an ingredient runs short", async () => {
    const { recipe } = await marinadeBatch();
    await expect(produce("owner", recipe, { batches: 11 })).rejects.toThrow("insufficient_stock");
    expect((await stockOf(pork)).quantity).toBe(20);
    expect(await rows("select 1 from public.production_batches")).toEqual([]);
  });

  it("reverses a whole batch once, and only while the finished item is there", async () => {
    const { recipe } = await marinadeBatch();
    const { id } = await produce("kitchen", recipe);
    const [out] = await rows<{ id: string }>(
      "select id from public.stock_movements where type = 'production'",
    );
    await expect(
      call("owner", "request_stock_reversal", randomUUID(), out!.id, "Mistake"),
    ).rejects.toThrow("reverse_batch");
    await call("owner", "reverse_production", id, "Recorded twice");
    expect(await stockOf(pork)).toEqual({ quantity: 20, value: 6000 });
    expect(await stockOf(marinade)).toEqual({ quantity: 0, value: 0 });
    await expect(call("owner", "reverse_production", id, "Again please")).rejects.toThrow(
      "cannot_reverse",
    );
    const next = await produce("kitchen", recipe);
    await call(
      "owner",
      "submit_stock_request",
      randomUUID(),
      "adjustment",
      BRUNCH,
      freezer,
      marinade,
      -2,
      "L",
      null,
      "Used",
    );
    await expect(call("owner", "reverse_production", next.id, "Too late")).rejects.toThrow(
      "insufficient_stock",
    );
    expect((await stockOf(pork)).quantity).toBe(19);
  });
});

describe("ready for the point of sale", () => {
  const usage = (size: string, takeout: boolean, at?: string) =>
    rows<{ version_id: string; item_id: string; quantity: string }>(
      `select * from public.menu_item_usage($1, $2${at ? ", $3::text::timestamptz" : ""})`,
      at ? [size, takeout, at] : [size, takeout],
    );

  it("takes the prepared item, never its raw ingredients again", async () => {
    await marinadeBatch();
    const ribs = await addMenuItem("Ribs", { sizes: 2 });
    await saveRecipe("owner", menuDetails(ribs), [
      { ingredient_id: marinade, quantity: 2, unit: "L" },
      { ingredient_id: box, quantity: 1, unit: "pcs", is_packaging: true, takeout_only: true },
    ]);
    const dineIn = await usage(ribs.large, false);
    expect(dineIn.map((row) => [row.item_id, Number(row.quantity)])).toEqual([[marinade, 0.3]]);
    expect((await usage(ribs.large, true)).map((row) => row.item_id)).toEqual([marinade, box]);
  });

  it("uses the version approved at the time of the sale, and deducts one sale once", async () => {
    const adobo = await addMenuItem("Adobo");
    const first = await saveRecipe("owner", menuDetails(adobo), adoboLines());
    const { now } = (await rows<{ now: string }>("select clock_timestamp()::text as now"))[0]!;
    // This database's clock counts in milliseconds.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await saveRecipe("owner", menuDetails(adobo, { servings: 5 }), adoboLines(), {
      recipe: first.recipe,
    });
    const earlier = await usage(adobo.size, false, now);
    expect(earlier.map((row) => [row.version_id, Number(row.quantity)])).toEqual([
      [first.version, 0.2],
      [first.version, 0.05],
    ]);
    expect((await usage(adobo.size, false))[0]).toMatchObject({ version_id: second.version });
    const post = () =>
      rows(
        "select public.post_stock_movement('sale:1:' || u.item_id, 'consumption', $1, $2, u.item_id, -u.quantity, i.base_unit, null, 'Sale', $3, null) from public.menu_item_usage($4, false, $5::text::timestamptz) u join public.ingredients i on i.id = u.item_id",
        [BRUNCH, freezer, people.owner, adobo.size, now],
      );
    await post();
    await expect(post()).rejects.toThrow("already_posted");
    expect((await stockOf(pork)).quantity).toBe(19.8);
  });
});

describe("portion checks", () => {
  const check = (
    size: string,
    actual: number,
    reason: string | null = "Scoop too big",
    person: Person = "kitchen",
  ) =>
    call<{ isOutside: boolean; variancePct: number }>(
      person,
      "record_portion_check",
      randomUUID(),
      BRUNCH,
      size,
      actual,
      people.kitchen,
      reason,
    );

  it("measures the difference, needs a reason outside the limit, and warns when it repeats", async () => {
    const adobo = await addMenuItem("Adobo", { sizes: 2 });
    await saveRecipe("owner", menuDetails(adobo), adoboLines());
    expect(await check(adobo.size, 260, null)).toMatchObject({ isOutside: false, variancePct: 4 });
    // Large is 1.5 servings: 375 g.
    expect(await check(adobo.large, 375, null)).toMatchObject({ isOutside: false, variancePct: 0 });
    await expect(check(adobo.size, 275, null)).rejects.toThrow("reason_required");
    for (let index = 0; index < 3; index += 1) await check(adobo.size, 275);
    const list = await call<{
      alerts: { kind: string; times: number }[];
      checks: { costVariance: number }[];
    }>("manager", "list_portion_checks", BRUNCH, today, today);
    expect(list.alerts.map((alert) => [alert.kind, alert.times])).toEqual([
      ["item", 3],
      ["person", 3],
    ]);
    // 64 for 250 g, so 25 g too much is 6.40.
    expect(list.checks[0]!.costVariance).toBeCloseTo(6.4, 6);
    const [kitchen] = (
      await call<{ checks: { costVariance: null }[] }>(
        "kitchen",
        "list_portion_checks",
        BRUNCH,
        today,
        today,
      )
    ).checks;
    expect(kitchen!.costVariance).toBeNull();
  });

  it("keeps a wrong measurement on record without counting it", async () => {
    const adobo = await addMenuItem("Adobo");
    await saveRecipe("owner", menuDetails(adobo), adoboLines());
    await check(adobo.size, 2500);
    const [saved] = await rows<{ id: string }>("select id from public.portion_checks");
    await expect(
      call("kitchen", "void_portion_check", saved!.id, "Typing mistake"),
    ).rejects.toThrow("not_allowed");
    await call("manager", "void_portion_check", saved!.id, "Typing mistake");
    const list = await call<{ alerts: unknown[]; checks: { isVoid: boolean }[] }>(
      "manager",
      "list_portion_checks",
      BRUNCH,
      today,
      today,
    );
    expect(list.alerts).toEqual([]);
    expect(list.checks[0]!.isVoid).toBe(true);
  });
});

describe("price changes", () => {
  it("finds every menu item a dearer ingredient reaches, also through a prepared item", async () => {
    const supplier = randomUUID();
    await call(
      "owner",
      "save_supplier",
      supplier,
      RESTAURANT,
      "Meat shop",
      null,
      null,
      null,
      0,
      "{}",
    );
    const buy = async (price: number) => {
      const [request, order] = [randomUUID(), randomUUID()];
      const line = { ingredient_id: pork, quantity: 1, unit: "kg", price };
      await call(
        "owner",
        "save_purchase_request",
        request,
        BRUNCH,
        supplier,
        today,
        "Weekly stock",
        [line],
        true,
      );
      await call(
        "owner",
        "save_purchase_order",
        order,
        request,
        supplier,
        today,
        0,
        0,
        "none",
        [line],
        null,
      );
      await call(
        "owner",
        "record_stock_receipt",
        randomUUID(),
        order,
        "invoice",
        `INV-${price}`,
        today,
        0,
        "none",
        false,
        null,
        null,
        [{ ingredient_id: pork, delivered: 1, rejected: 0, price, storage_location_id: freezer }],
      );
    };
    await buy(300);
    await buy(360);
    await marinadeBatch();
    const adobo = await addMenuItem("Adobo");
    await saveRecipe("owner", menuDetails(adobo), adoboLines());
    const ribs = await addMenuItem("Ribs");
    await saveRecipe("owner", menuDetails(ribs), [
      { ingredient_id: marinade, quantity: 2, unit: "L" },
    ]);
    const events = await call<{
      priceIncreases: { ingredient: string; affected: { name: string; effect: number }[] }[];
    }>("manager", "food_cost_events", BRUNCH, today, today);
    // 60 more per kilo: 0.2 kg per Adobo, and 0.05 kg inside the marinade of each Ribs.
    expect(events.priceIncreases[0]!.ingredient).toBe("Pork");
    expect(events.priceIncreases[0]!.affected).toEqual([
      expect.objectContaining({ name: "Adobo", effect: expect.closeTo(12, 6) }),
      expect.objectContaining({ name: "Ribs", effect: expect.closeTo(3, 6) }),
    ]);
  });
});

describe("who may do what", () => {
  it("hides costs from the kitchen and keeps other branches out", async () => {
    const adobo = await addMenuItem("Adobo");
    const menu = await saveRecipe("owner", menuDetails(adobo), adoboLines());
    const batch = await marinadeBatch();
    const { id } = await produce("kitchen", batch.recipe);
    expect(await call<unknown[]>("kitchen", "list_ingredient_costs")).toEqual([]);
    expect(await call<unknown[]>("kitchen", "list_menu_costs")).toEqual([]);
    const recipe = await call<{ versions: { costWhenApproved: null; lines: unknown[] }[] }>(
      "kitchen",
      "get_recipe",
      menu.recipe,
    );
    expect(recipe.versions[0]).toMatchObject({ costWhenApproved: null });
    expect(recipe.versions[0]!.lines).toHaveLength(2);
    expect(await call<{ cost: null }>("kitchen", "get_production_batch", id)).toMatchObject({
      cost: null,
    });

    expect(await call("otherManager", "get_recipe", menu.recipe)).toBeNull();
    expect(await call("otherManager", "get_production_batch", id)).toBeNull();
    expect((await call<{ items: unknown[] }>("otherManager", "list_menu")).items).toEqual([]);
    await expect(
      call("otherManager", "set_menu_status", adobo.id, BRUNCH, "inactive"),
    ).rejects.toThrow("not_allowed");
    await expect(
      call("otherManager", "set_menu_status", adobo.id, RICARDOS, "inactive"),
    ).rejects.toThrow("not_found");
    await expect(call("otherManager", "reverse_production", id, "Not mine")).rejects.toThrow(
      "not_allowed",
    );
    await expect(
      saveRecipe("otherManager", menuDetails(adobo), adoboLines(), { recipe: menu.recipe }),
    ).rejects.toThrow("not_allowed");
  });

  it("refuses people without the right role, and everyone who is not signed in", async () => {
    const adobo = await addMenuItem("Adobo");
    for (const person of ["cashier", "kitchen", "custodian", "purchasing"] as const) {
      await expect(saveRecipe(person, menuDetails(adobo), adoboLines())).rejects.toThrow(
        "not_allowed",
      );
      await expect(
        call(person, "request_menu_prices", randomUUID(), adobo.id, BRUNCH, "Cheaper", [
          { size_id: adobo.size, price: 1 },
        ]),
      ).rejects.toThrow("not_allowed");
    }
    for (const table of [
      "menu_items",
      "recipes",
      "recipe_versions",
      "recipe_lines",
      "production_batches",
      "portion_checks",
      "recipe_cost_snapshots",
    ]) {
      await expect(runAs(db, "owner", `select * from public.${table}`)).rejects.toThrow(
        "permission denied",
      );
    }
    for (const name of [
      "list_menu",
      "list_recipes",
      "list_menu_costs",
      "list_production_batches",
    ]) {
      await expect(call("anonymous", name)).rejects.toThrow("permission denied");
    }
    await expect(call("owner", "current_costs", BRUNCH)).rejects.toThrow("permission denied");
  });
});
