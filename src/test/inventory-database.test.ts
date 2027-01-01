// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, RESTAURANT, runAs, type Person } from "./database";

/** Calls the inventory functions as different employees, in a private in-memory database. */
let db: PGlite;
let freezer: string;
let chiller: string;
let rice: string;

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

async function as<T = Record<string, unknown>>(
  person: Person | "anonymous",
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return runAs<T>(db, person, sql, params);
}

interface RequestOptions {
  id?: string;
  kind?: "opening_balance" | "adjustment";
  quantity: number;
  unit?: string;
  cost?: number;
  location?: string;
}

async function request(person: Person, options: RequestOptions) {
  const id = options.id ?? randomUUID();
  const [row] = await as<{ result: { reference: string; status: string } }>(
    person,
    "select public.submit_stock_request($1, $2, $3, $4, $5, $6, $7, $8, $9) as result",
    [
      id,
      options.kind ?? "adjustment",
      BRUNCH,
      options.location ?? freezer,
      rice,
      options.quantity,
      options.unit ?? "kg",
      options.cost ?? null,
      "Test reason",
    ],
  );
  return { id, ...row!.result };
}

function open(quantity: number, unit: string, cost: number, location = freezer) {
  return request("owner", { kind: "opening_balance", quantity, unit, cost, location });
}

function review(person: Person, id: string, approve = true, note: string | null = null) {
  return as(person, "select public.review_stock_request($1, $2, $3)", [id, approve, note]);
}

interface OverviewRow {
  branchId: string;
  amounts: Record<"opening" | "received" | "released" | "adjusted" | "current", number> | null;
  averageCost: number | null;
  value: number | null;
  status: string;
}

async function overview(person: Person, location: string | null = null) {
  const [row] = await as<{ result: OverviewRow[] }>(
    person,
    "select public.inventory_overview($1, $2, null) as result",
    [BRUNCH, location],
  );
  return row!.result[0]!;
}

async function movements(): Promise<
  { id: string; type: string; quantity: string; value: string }[]
> {
  return rows("select id::text, type, quantity, value from public.stock_movements order by id");
}

/** What receiving and sales will do in later phases: post from inside the database. */
function post(type: string, quantity: number, cost: number | null, key: string = randomUUID()) {
  return db.query(
    "select public.post_stock_movement($1, $2, $3, $4, $5, $6, 'kg', $7, 'Later module', $8, null)",
    [key, type, BRUNCH, freezer, rice, quantity, cost, people.owner],
  );
}

async function addIngredient(name: string, base: string, purchase: string, factor: number) {
  const id = randomUUID();
  await as("owner", "select public.save_ingredient($1, $2, $3, 'rice', $4, $5, $6, $7)", [
    id,
    RESTAURANT,
    name,
    base,
    purchase,
    factor,
    JSON.stringify([{ branch_id: BRUNCH, minimum_stock: 10, storage_location_id: freezer }]),
  ]);
  return id;
}

async function startCount(person: Person, blind: boolean) {
  const id = randomUUID();
  await as(
    person,
    "select public.start_stock_count($1, $2, $3, (now() at time zone 'Asia/Manila')::date, $4)",
    [id, BRUNCH, freezer, blind],
  );
  return id;
}

function saveCount(person: Person, id: string, quantity: number | null, submit = true, note = "") {
  return as(person, "select public.save_stock_count($1, $2, $3)", [
    id,
    JSON.stringify([{ ingredient_id: rice, quantity, unit: "kg", explanation: note }]),
    submit,
  ]);
}

async function countSheet(person: Person, id: string) {
  const [row] = await as<{
    result: {
      lines: { expected: number | null; variance: number | null; varianceValue: number | null }[];
    };
  }>(person, "select public.get_stock_count($1) as result", [id]);
  return row!.result.lines[0]!;
}

function reviewCount(person: Person, id: string, explanations: Record<string, string> = {}) {
  return as(person, "select public.review_stock_count($1, true, null, $2)", [
    id,
    JSON.stringify(explanations),
  ]);
}

beforeAll(async () => {
  db = await createTestDatabase();
  const locations = await rows<{ id: string; name: string }>(
    "select id, name from public.storage_locations where branch_id = $1",
    [BRUNCH],
  );
  freezer = locations.find((item) => item.name === "Freezer")!.id;
  chiller = locations.find((item) => item.name === "Chiller")!.id;
}, 60_000);

// Each test gets its own ingredient, so ledgers never mix.
beforeEach(async () => {
  await db.exec(`
    set session_replication_role = replica;
    delete from public.stock_count_lines; delete from public.stock_counts; delete from public.stock_requests;
    delete from public.stock_movements; delete from public.ingredient_branches; delete from public.ingredients;
    delete from public.audit_logs;
    set session_replication_role = origin;
  `);
  rice = await addIngredient("Rice", "kg", "sack", 25);
});

describe("units and costs", () => {
  it("turns 2 sacks of 25 kg at ₱1,250 into 50 kg at ₱50 per kg", async () => {
    await open(2, "sack", 1250);
    expect(await overview("owner")).toMatchObject({
      amounts: { opening: 50, current: 50 },
      averageCost: 50,
      value: 2500,
    });
  });

  it("converts grams to kilograms on its own", async () => {
    await open(1500, "g", 0.05);
    expect(await overview("owner")).toMatchObject({ amounts: { current: 1.5 }, averageCost: 50 });
  });

  it("refuses a unit the ingredient has no conversion for", async () => {
    await expect(open(1, "box", 100)).rejects.toThrow("unit_not_allowed");
  });

  it("averages costs by weight and values what is left at that average", async () => {
    await open(10, "kg", 40);
    await post("receiving", 30, 60);
    await post("consumption", -20, null);
    // (10 × 40 + 30 × 60) / 40 = 55
    expect(await overview("owner")).toMatchObject({
      amounts: { opening: 10, received: 30, released: 20, current: 20 },
      averageCost: 55,
      value: 1100,
    });
  });

  it("leaves no value behind when stock runs out", async () => {
    await open(3, "kg", 33.333333);
    await post("wastage", -1, null);
    await post("consumption", -2, null);
    expect(await overview("owner")).toMatchObject({
      amounts: { current: 0 },
      value: 0,
      status: "out",
    });
  });

  it("changes the average cost without changing the quantity", async () => {
    await open(10, "kg", 40);
    await as(
      "manager",
      "select public.set_ingredient_cost($1, $2, $3, 1500, 'sack', 'New price')",
      [randomUUID(), BRUNCH, rice],
    );
    expect(await overview("owner")).toMatchObject({
      amounts: { current: 10 },
      averageCost: 60,
      value: 600,
    });
  });

  it("flags stock at or below the minimum", async () => {
    await open(11, "kg", 40);
    expect((await overview("owner")).status).toBe("ok");
    await post("consumption", -1, null);
    expect((await overview("owner")).status).toBe("low");
  });
});

describe("values that are not numbers", () => {
  it("refuses a NaN cost, so the average cost stays as it was", async () => {
    await open(5, "kg", 50);
    await expect(
      as("manager", "select public.set_ingredient_cost($1, $2, $3, 'NaN', 'kg', 'Oops')", [
        randomUUID(),
        BRUNCH,
        rice,
      ]),
    ).rejects.toThrow("_is_number");
    expect((await overview("owner")).averageCost).toBe(50);
  });

  it("refuses a NaN quantity before it can be approved", async () => {
    await open(5, "kg", 50);
    await expect(request("custodian", { quantity: Number.NaN })).rejects.toThrow("_is_number");
    expect((await overview("owner")).amounts?.current).toBe(5);
  });

  it("guards every numeric column, including ones filled by other modules", async () => {
    const unguarded = await rows<{ column: string }>(`
      select c.table_name || '.' || c.column_name as "column"
      from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name)
      where c.table_schema = 'public' and c.data_type = 'numeric' and t.table_type = 'BASE TABLE'
        and not exists (select 1 from pg_constraint k
          where k.conrelid = format('public.%I', c.table_name)::regclass
            and k.conname = c.table_name || '_' || c.column_name || '_is_number')
    `);
    expect(unguarded).toEqual([]);
  });
});

describe("the ledger", () => {
  it("never posts the same thing twice", async () => {
    await open(10, "kg", 40);
    await post("receiving", 5, 40, "delivery-1");
    await expect(post("receiving", 5, 40, "delivery-1")).rejects.toThrow("already_posted");

    const id = randomUUID();
    await request("owner", { id, quantity: -1 });
    await request("owner", { id, quantity: -1 });
    expect((await overview("owner")).amounts?.current).toBe(14);
  });

  it("accepts only one opening balance per location", async () => {
    await open(10, "kg", 40);
    await expect(open(10, "kg", 40)).rejects.toThrow("opening_exists");
  });

  it("never lets a location go below zero, even when another location has stock", async () => {
    await open(10, "kg", 40);
    await open(5, "kg", 40, chiller);
    await expect(request("owner", { quantity: -11 })).rejects.toThrow("insufficient_stock");
    expect((await overview("owner")).amounts?.current).toBe(15);
  });

  it("keeps each storage location separate", async () => {
    await open(10, "kg", 40);
    await open(5, "kg", 40, chiller);
    expect((await overview("owner", chiller)).amounts?.current).toBe(5);
  });

  it("cannot be edited, deleted or emptied, even by server code", async () => {
    await open(10, "kg", 40);
    for (const sql of [
      "update public.stock_movements set quantity = 99",
      "delete from public.stock_movements",
      "truncate public.stock_movements cascade",
    ]) {
      await expect(db.query(sql)).rejects.toThrow("ledger_is_permanent");
    }
  });

  it("corrects a mistake with one reversal, and keeps both entries", async () => {
    await open(10, "kg", 40);
    const [opening] = await movements();
    const reverse = () =>
      as("owner", "select public.request_stock_reversal($1, $2, 'Wrong quantity')", [
        randomUUID(),
        opening!.id,
      ]);
    await reverse();
    await expect(reverse()).rejects.toThrow("already_posted");
    expect((await movements()).map((row) => row.type)).toEqual(["opening_balance", "reversal"]);
    expect(await overview("owner")).toMatchObject({
      amounts: { opening: 0, current: 0 },
      value: 0,
    });
  });
});

describe("approvals", () => {
  beforeEach(() => open(20, "kg", 50));

  it("posts nothing until a manager approves the custodian's request", async () => {
    const { id, status } = await request("custodian", { quantity: -4 });
    expect(status).toBe("pending");
    expect((await overview("owner")).amounts?.current).toBe(20);
    await review("manager", id);
    expect((await overview("owner")).amounts).toMatchObject({ adjusted: -4, current: 16 });
    await expect(review("manager", id)).rejects.toThrow("already_reviewed");
  });

  it("does not let managers approve their own request", async () => {
    const { id } = await request("manager", { quantity: -4 });
    await expect(review("manager", id)).rejects.toThrow("own_request");
    await review("secondManager", id);
    expect((await overview("owner")).amounts?.current).toBe(16);
  });

  it("does not let custodians or administrators approve", async () => {
    const { id } = await request("custodian", { quantity: -4 });
    await expect(review("custodian", id)).rejects.toThrow("not_allowed");
    await expect(review("administrator", id)).rejects.toThrow("not_allowed");
  });

  it("changes nothing when a request is rejected", async () => {
    const { id } = await request("custodian", { quantity: -4 });
    await review("manager", id, false, "Count again");
    expect((await overview("owner")).amounts?.current).toBe(20);
  });

  it("holds a request when the sack size changed after it was made", async () => {
    const { id } = await request("custodian", { quantity: 1, unit: "sack" });
    await as(
      "owner",
      "select public.save_ingredient($1, $2, 'Rice', 'rice', 'kg', 'sack', 50, '[]')",
      [rice, RESTAURANT],
    );
    await expect(review("manager", id)).rejects.toThrow("conversion_changed");
  });
});

describe("physical counts", () => {
  beforeEach(() => open(20, "kg", 50));

  it("posts the variance only after someone else approves it with an explanation", async () => {
    const id = await startCount("manager", true);
    await saveCount("manager", id, 17.5);
    expect((await overview("owner")).amounts?.current).toBe(20);
    await expect(reviewCount("manager", id)).rejects.toThrow("own_request");
    await expect(reviewCount("owner", id)).rejects.toThrow("explanation_required");
    expect(await countSheet("owner", id)).toMatchObject({
      expected: 20,
      variance: -2.5,
      varianceValue: -125,
    });
    await reviewCount("owner", id, { [rice]: "Missing sack" });
    expect(await overview("owner")).toMatchObject({
      amounts: { adjusted: -2.5, current: 17.5 },
      value: 875,
    });
  });

  it("hides expected stock from a blind counter everywhere until it is approved", async () => {
    const id = await startCount("custodian", true);
    await saveCount("custodian", id, 18);
    expect(await countSheet("custodian", id)).toMatchObject({ expected: null, variance: null });
    expect(await overview("custodian")).toMatchObject({ amounts: null, status: "counting" });
    expect(await as("custodian", "select id from public.stock_movements")).toEqual([]);
    await expect(
      as("custodian", "select expected_quantity from public.stock_count_lines"),
    ).rejects.toThrow("permission denied");
    await reviewCount("manager", id, { [rice]: "Spillage" });
    expect(await countSheet("custodian", id)).toMatchObject({ expected: 20, variance: -2 });
  });

  it("does not turn stock used after counting into a variance", async () => {
    const id = await startCount("custodian", true);
    await saveCount("custodian", id, 20, false);
    await post("consumption", -5, null);
    await saveCount("custodian", id, 20);
    await reviewCount("manager", id);
    expect((await overview("owner")).amounts?.current).toBe(15);
  });

  it("treats a blank line as not counted, not as zero", async () => {
    const id = await startCount("custodian", true);
    await expect(saveCount("custodian", id, null)).rejects.toThrow("nothing_counted");
  });
});

it("gives every new restaurant a storage location to start with", async () => {
  await as("owner", "select public.create_restaurant('Third Place', 'Main Branch', '')");
  expect(
    await rows(`select l.name from public.storage_locations l join public.branches b on b.id = l.branch_id
      join public.restaurants r on r.id = b.restaurant_id where r.name = 'Third Place'`),
  ).toEqual([{ name: "Main Storage" }]);
});

describe("who can see and do what", () => {
  beforeEach(() => open(20, "kg", 50));

  it("shows another branch's employee nothing, and accepts nothing from them", async () => {
    const [list] = await as<{ i: unknown[]; o: unknown[]; m: unknown[] }>(
      "otherCustodian",
      `select public.list_ingredients() as i, public.inventory_overview($1) as o,
        public.list_stock_movements($1) as m`,
      [BRUNCH],
    );
    expect(list).toEqual({ i: [], o: [], m: [] });
    for (const table of ["ingredients", "stock_movements", "ingredient_branches"]) {
      expect(await as("otherCustodian", `select count(*)::int as n from public.${table}`)).toEqual([
        { n: 0 },
      ]);
    }
    await expect(request("otherCustodian", { quantity: 1 })).rejects.toThrow("not_allowed");
  });

  it("shows quantities but no costs to inventory and purchasing staff", async () => {
    for (const person of ["custodian", "purchasing"] as const) {
      expect(await overview(person)).toMatchObject({
        amounts: { current: 20 },
        averageCost: null,
        value: null,
      });
      await expect(as(person, "select unit_cost from public.stock_movements")).rejects.toThrow(
        "permission denied",
      );
    }
    expect(await overview("administrator")).toMatchObject({ value: 1000 });
  });

  it("keeps cashiers and signed-out visitors out", async () => {
    expect(await as("cashier", "select public.inventory_overview() as r")).toEqual([{ r: [] }]);
    expect(await as("cashier", "select id from public.ingredients")).toEqual([]);
    await expect(request("cashier", { quantity: 1 })).rejects.toThrow("not_allowed");
    await expect(as("anonymous", "select public.inventory_overview()")).rejects.toThrow(
      "permission denied",
    );
    await expect(as("anonymous", "select id from public.ingredients")).rejects.toThrow(
      "permission denied",
    );
  });

  it("lets only authorized roles create ingredients and change costs", async () => {
    const add = (person: Person) =>
      as(person, "select public.save_ingredient($1, $2, 'Pork', 'meat', 'kg', 'kg', 1, '[]')", [
        randomUUID(),
        RESTAURANT,
      ]);
    const cost = (person: Person) =>
      as(person, "select public.set_ingredient_cost($1, $2, $3, 1, 'kg', 'Cheaper')", [
        randomUUID(),
        BRUNCH,
        rice,
      ]);
    await expect(add("custodian")).rejects.toThrow("not_allowed");
    await expect(add("purchasing")).rejects.toThrow("not_allowed");
    await expect(cost("custodian")).rejects.toThrow("not_allowed");
    await expect(cost("administrator")).rejects.toThrow("not_allowed");
    await add("manager");
    expect(await rows("select code from public.ingredients order by code")).toEqual([
      { code: "ING-0001" },
      { code: "ING-0002" },
    ]);
  });

  it("gives the app no direct way to write stock", async () => {
    for (const sql of [
      "insert into public.ingredients (id) values (gen_random_uuid())",
      "update public.stock_movements set reason = 'x'",
      "delete from public.stock_movements",
      "update public.stock_requests set status = 'approved'",
      "insert into public.role_permissions values ('cashier', 'inventory.approve')",
    ]) {
      await expect(as("owner", sql)).rejects.toThrow("permission denied");
    }
    await expect(
      as(
        "owner",
        "select public.post_stock_movement('x', 'receiving', $1, $2, $3, 1, 'kg', 1, 'x', $4, null)",
        [BRUNCH, freezer, rice, people.owner],
      ),
    ).rejects.toThrow("permission denied");
  });

  it("records who asked, who approved and what changed in the audit log", async () => {
    const { id } = await request("custodian", { quantity: -4 });
    await review("manager", id);
    const log = await rows<{ actor_name: string; action: string }>(
      "select actor_name, action from public.audit_logs where entity_id = $1 order by id",
      [id],
    );
    expect(log).toEqual([
      { actor_name: "custodian", action: "requested" },
      { actor_name: "manager", action: "approved" },
    ]);
  });
});
