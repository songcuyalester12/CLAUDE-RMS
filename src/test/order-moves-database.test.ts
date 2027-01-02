// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, RESTAURANT, runAs, type Person } from "./database";

/** What travels with an order when a bill is split or two orders are joined. */
let db: PGlite;
let size: string;
let category: string;

async function call<T = null>(person: Person, name: string, ...args: unknown[]) {
  const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as result`;
  const [row] = await runAs<{ result: T }>(db, person, sql, args);
  return row!.result;
}

const one = async <T>(sql: string, params: unknown[]) => (await db.query<T>(sql, params)).rows[0];

async function direct(sql: string, params: unknown[]) {
  await db.exec("set session_replication_role = replica");
  await db.query(sql, params);
  await db.exec("set session_replication_role = origin");
}

async function order(type: "takeout" | "delivery", dishes = 1) {
  const id = randomUUID();
  await direct(
    "insert into public.pos_orders (id, branch_id, order_type, status, created_by) values ($1,$2,$3,'open',$4)",
    [id, BRUNCH, type, people.cashier],
  );
  const lines: string[] = [];
  for (let i = 0; i < dishes; i++) {
    lines.push(randomUUID());
    await direct(
      "insert into public.pos_order_lines (id, order_id, branch_id, size_id, price, is_combo) values ($1,$2,$3,$4,100,false)",
      [lines[i], id, BRUNCH, size],
    );
  }
  return { id, lines };
}

const extras = (id: string) =>
  one<{
    note: string | null;
    customer_name: string | null;
    customer_phone: string | null;
    delivery_address: string | null;
    rider: string | null;
  }>(
    "select note, customer_name, customer_phone, delivery_address, rider from public.pos_orders where id = $1",
    [id],
  );

const note = (id: string, text: string) => call("cashier", "set_pos_order_note", id, text);
const deliverTo = (id: string, name: string) =>
  call("cashier", "set_pos_delivery", id, name, "0917 000 0000", "12 Rizal St", "Jun");

beforeAll(async () => {
  db = await createTestDatabase();
  category = randomUUID();
  await db.query(
    "insert into public.menu_categories (id, restaurant_id, name) values ($1,$2,'Meals')",
    [category, RESTAURANT],
  );
  const item = randomUUID();
  size = randomUUID();
  await db.query(
    "insert into public.menu_items (id, restaurant_id, category_id, kind, name, code, dine_in, takeout) values ($1,$2,$3,'dish','Adobo','A1',true,true)",
    [item, RESTAURANT, category],
  );
  await db.query(
    "insert into public.menu_item_sizes (id, menu_item_id, name, position) values ($1,$2,'Regular',0)",
    [size, item],
  );
});

beforeEach(async () => {
  await db.exec("delete from public.loyalty_stamps; delete from public.loyalty_members;");
});

describe("splitting a bill", () => {
  it("gives the new bill the same note and delivery details", async () => {
    const source = await order("delivery", 2);
    await note(source.id, "Less spicy");
    await deliverTo(source.id, "Ana");
    const next = randomUUID();
    await call("cashier", "split_pos_order", source.id, next, `{${source.lines[1]}}`);
    expect(await extras(next)).toEqual(await extras(source.id));
    expect((await extras(next))!.note).toBe("Less spicy");
    expect((await extras(next))!.customer_name).toBe("Ana");
  });
});

describe("joining orders", () => {
  it("keeps both notes, and the delivery details of the order that had them", async () => {
    const from = await order("delivery");
    const into = await order("delivery");
    await note(from.id, "No onions");
    await note(into.id, "Less spicy");
    await deliverTo(from.id, "Ana");
    await call("cashier", "merge_pos_orders", from.id, into.id);
    expect(await extras(into.id)).toMatchObject({
      note: "Less spicy / No onions",
      customer_name: "Ana",
      delivery_address: "12 Rizal St",
    });
  });

  it("does not repeat a note both orders share, and keeps to 200 letters", async () => {
    const a = await order("takeout");
    const b = await order("takeout");
    await note(a.id, "Birthday");
    await note(b.id, "Birthday");
    await call("cashier", "merge_pos_orders", a.id, b.id);
    expect((await extras(b.id))!.note).toBe("Birthday");
    const c = await order("takeout");
    await note(c.id, "x".repeat(200));
    await call("cashier", "merge_pos_orders", c.id, b.id);
    expect((await extras(b.id))!.note).toHaveLength(200);
  });

  it("moves the customer's loyalty stamp to the order that stays", async () => {
    const from = await order("takeout");
    const into = await order("takeout");
    const member = randomUUID();
    await direct(
      "insert into public.loyalty_members (id, restaurant_id, name, mobile, card_token) values ($1,$2,'Maria','09171234567',$3)",
      [member, RESTAURANT, randomUUID()],
    );
    await direct(
      "insert into public.loyalty_stamps (order_id, member_id, min_amount, added_by) values ($1,$2,100,$3)",
      [from.id, member, people.cashier],
    );
    await call("cashier", "merge_pos_orders", from.id, into.id);
    expect(
      await one("select order_id from public.loyalty_stamps where member_id = $1", [member]),
    ).toEqual({ order_id: into.id });
  });
});

describe("the order screen", () => {
  it("knows which dishes never show in the kitchen", async () => {
    const source = await order("takeout");
    const read = async () =>
      (await call<{ lines: { inKitchen: boolean }[] }>("cashier", "get_pos_order", source.id))
        .lines[0]!.inKitchen;
    expect(await read()).toBe(true);
    await db.query("update public.menu_categories set station = 'none' where id = $1", [category]);
    expect(await read()).toBe(false);
  });
});
