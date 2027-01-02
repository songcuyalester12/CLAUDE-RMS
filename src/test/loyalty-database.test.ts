// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, RESTAURANT, runAs, type Person } from "./database";

let db: PGlite;
let size: string;
let leche: string;
let adobo: string;
let token: string;

async function call<T = Record<string, unknown>>(
  person: Person | "anonymous",
  name: string,
  ...args: unknown[]
) {
  const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as result`;
  const [row] = await runAs<{ result: T }>(db, person, sql, args);
  return row!.result;
}

async function direct(sql: string, params: unknown[]) {
  await db.exec("set session_replication_role = replica");
  await db.query(sql, params);
  await db.exec("set session_replication_role = origin");
}

/** An order written straight in, with one line per price. */
async function order(
  status: "open" | "paid",
  prices: number[],
  sizes: string[] = [],
  branch = BRUNCH,
) {
  const id = randomUUID();
  const total = prices.reduce((sum, price) => sum + price, 0);
  const paid = status === "paid";
  await direct(
    `insert into public.pos_orders (id, branch_id, order_type, table_no, status, created_by, paid_by, paid_at, total)
     values ($1,$2,'takeout',null,$3,$4,$5,${paid ? "now()" : "null"},$6)`,
    [id, branch, status, people.cashier, paid ? people.cashier : null, paid ? total : null],
  );
  const lines: string[] = [];
  for (const price of prices) {
    const line = randomUUID();
    lines.push(line);
    await direct(
      "insert into public.pos_order_lines (id, order_id, branch_id, size_id, price, is_combo) values ($1,$2,$3,$4,$5,false)",
      [line, id, branch, sizes[lines.length - 1] ?? size, price],
    );
  }
  return { id, lines };
}

async function join(mobile: string, card = randomUUID()) {
  await call("anonymous", "loyalty_join", token, card, "Maria", mobile, true, false);
  const found = await call<{ id: string }>("cashier", "loyalty_find", BRUNCH, mobile);
  return { card, id: found.id };
}

const card = (value: string) => call("anonymous", "loyalty_card", value);

async function stamped(member: string, amount = 250) {
  const sale = await order("paid", [amount]);
  await call("cashier", "loyalty_attach", sale.id, member);
  return sale;
}

const settings = (on: boolean, minimum = 200, needed = 3) =>
  call<string | null>("manager", "loyalty_save", BRUNCH, on, minimum, needed, [size, leche]);

beforeAll(async () => {
  db = await createTestDatabase();
  const category = randomUUID();
  await db.query(
    "insert into public.menu_categories (id, restaurant_id, name) values ($1,$2,'Drinks')",
    [category, RESTAURANT],
  );
  const dish = async (name: string, code: string) => {
    const item = randomUUID();
    const id = randomUUID();
    await db.query(
      "insert into public.menu_items (id, restaurant_id, category_id, kind, name, code, dine_in, takeout) values ($1,$2,$3,'dish',$4,$5,true,true)",
      [item, RESTAURANT, category, name, code],
    );
    await db.query(
      "insert into public.menu_item_sizes (id, menu_item_id, name, position) values ($1,$2,'Regular',0)",
      [id, item],
    );
    return id;
  };
  size = await dish("Halo-halo", "MI-1");
  leche = await dish("Leche Flan", "MI-2");
  adobo = await dish("Adobo", "MI-3");
}, 60_000);

beforeEach(async () => {
  await db.exec(
    "delete from public.loyalty_rewards; delete from public.loyalty_stamps; delete from public.loyalty_members; delete from public.loyalty_programs;",
  );
  token = (await settings(true))!;
});

it("lets a customer join without a login and see an empty card", async () => {
  const { card: secret } = await join("0917 123 4567");
  expect(await card(secret)).toMatchObject({
    name: "Maria",
    stamps: 0,
    needed: 3,
    rewards: ["Halo-halo", "Leche Flan"],
    minimum: 200,
  });
});

it("needs consent, a Philippine mobile number and a program that is on", async () => {
  const again = (mobile: string, consent: boolean) =>
    call("anonymous", "loyalty_join", token, randomUUID(), "Ben", mobile, consent, false);
  await expect(again("09171234567", false)).rejects.toThrow("consent_required");
  await expect(again("12345", true)).rejects.toThrow("mobile_invalid");
  await settings(false);
  await expect(again("09171234567", true)).rejects.toThrow("loyalty_off");
});

it("never opens an existing card from its mobile number", async () => {
  await join("09171234567");
  await expect(
    call("anonymous", "loyalty_join", token, randomUUID(), "Other", "+639171234567", true, false),
  ).rejects.toThrow("mobile_taken");
});

it("gives one stamp for a paid order of the minimum, once", async () => {
  const member = await join("09171234567");
  const sale = await stamped(member.id);
  await call("cashier", "loyalty_attach", sale.id, member.id);
  await stamped(member.id, 150);
  expect(await card(member.card)).toMatchObject({ stamps: 1 });
  const other = await join("09170000000");
  await expect(call("cashier", "loyalty_attach", sale.id, other.id)).rejects.toThrow(
    "already_stamped",
  );
});

it("counts a card added before payment only once the order is paid", async () => {
  const member = await join("09171234567");
  const sale = await order("open", [300]);
  await call("cashier", "loyalty_attach", sale.id, member.id);
  expect(await card(member.card)).toMatchObject({ stamps: 0 });
  await direct(
    "update public.pos_orders set status='paid', paid_by=$2, paid_at=now(), total=300 where id=$1",
    [sale.id, people.cashier],
  );
  expect(await card(member.card)).toMatchObject({ stamps: 1 });
});

it("takes the stamp back when the sale is cancelled or refunded below the minimum", async () => {
  const member = await join("09171234567");
  const first = await stamped(member.id);
  const second = await stamped(member.id, 300);
  await direct("update public.pos_orders set status='cancelled' where id=$1", [first.id]);
  await direct("update public.pos_orders set refund_amount=150 where id=$1", [second.id]);
  expect(await card(member.card)).toMatchObject({ stamps: 0 });
});

it("refuses to stamp an order paid on an earlier day", async () => {
  const member = await join("09171234567");
  const sale = await order("paid", [300]);
  await direct("update public.pos_orders set paid_at = now() - interval '2 days' where id=$1", [
    sale.id,
  ]);
  await expect(call("cashier", "loyalty_attach", sale.id, member.id)).rejects.toThrow("too_late");
});

it("makes the reward line free when the card is full, and gives the stamps back if removed", async () => {
  const member = await join("09171234567");
  await stamped(member.id);
  await stamped(member.id);
  const early = await order("open", [90]);
  await expect(
    call("cashier", "loyalty_redeem", early.id, member.id, early.lines[0]),
  ).rejects.toThrow("not_enough_stamps");
  await stamped(member.id);
  const treat = await order("open", [90, 90]);
  await call("cashier", "loyalty_redeem", treat.id, member.id, treat.lines[0]);
  const quote = await call<{ total: number }>("cashier", "quote_pos_order", treat.id, "[]");
  expect(Number(quote.total)).toBe(90);
  expect(await card(member.card)).toMatchObject({ stamps: 0 });
  const second = await order("open", [90]);
  await expect(
    call("cashier", "loyalty_redeem", second.id, member.id, second.lines[0]),
  ).rejects.toThrow("not_enough_stamps");
  await direct("update public.pos_order_lines set cancelled_at = now() where order_id = $1", [
    treat.id,
  ]);
  expect(await card(member.card)).toMatchObject({ stamps: 3 });
});

it("frees the choice the cashier taps, and nothing outside the list", async () => {
  const member = await join("09171234567");
  for (let i = 0; i < 3; i++) await stamped(member.id);
  const treat = await order("open", [120, 90, 70], [adobo, size, leche]);
  const state = await call<{ eligible: { lineId: string; name: string; price: number }[] }>(
    "cashier",
    "loyalty_order",
    treat.id,
  );
  expect(state.eligible.map((item) => item.name)).toEqual(["Halo-halo", "Leche Flan"]);
  await expect(
    call("cashier", "loyalty_redeem", treat.id, member.id, treat.lines[0]),
  ).rejects.toThrow("reward_not_on_order");
  await call("cashier", "loyalty_redeem", treat.id, member.id, treat.lines[2]);
  const quote = await call<{ total: number }>("cashier", "quote_pos_order", treat.id, "[]");
  expect(Number(quote.total)).toBe(210);
});

it("finds a card by its code or mobile number, for staff of that restaurant only", async () => {
  const member = await join("09171234567");
  expect(await call("cashier", "loyalty_find", BRUNCH, `RRMS:${member.id}`)).toMatchObject({
    id: member.id,
    name: "Maria",
  });
  expect(await call("cashier", "loyalty_find", BRUNCH, "09179999999")).toBeNull();
  await expect(call("kitchen", "loyalty_find", BRUNCH, "09171234567")).rejects.toThrow(
    "not_allowed",
  );
  await expect(call("anonymous", "loyalty_find", BRUNCH, "09171234567")).rejects.toThrow();
  await expect(runAs(db, "anonymous", "select * from public.loyalty_members")).rejects.toThrow(
    "permission denied",
  );
});

it("lets only a manager change settings, reissue and remove cards", async () => {
  const member = await join("09171234567");
  await expect(call("cashier", "loyalty_admin", BRUNCH)).rejects.toThrow("not_allowed");
  const admin = await call<{ members: unknown[]; joinToken: string }>(
    "manager",
    "loyalty_admin",
    BRUNCH,
  );
  expect(admin.joinToken).toBe(token);
  expect(admin.members).toHaveLength(1);
  const next = await call<string>("manager", "loyalty_reissue", BRUNCH, member.id);
  await expect(card(member.card)).rejects.toThrow("card_gone");
  expect(await card(next)).toMatchObject({ name: "Maria" });
  await call("manager", "loyalty_remove", BRUNCH, member.id);
  await expect(card(next)).rejects.toThrow("card_gone");
});

it("lets a customer delete the card and join again", async () => {
  const member = await join("09171234567");
  await call("anonymous", "loyalty_leave", member.card);
  await expect(card(member.card)).rejects.toThrow("card_gone");
  await join("09171234567");
});

it("needs at least one free item, from this restaurant, to turn on", async () => {
  const save = (ids: string[]) => call("manager", "loyalty_save", BRUNCH, true, 200, 3, ids);
  await expect(save([])).rejects.toThrow("reward_required");
  await expect(save([size, randomUUID()])).rejects.toThrow("not_found");
});
