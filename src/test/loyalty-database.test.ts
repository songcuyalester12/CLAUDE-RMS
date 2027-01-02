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
    "delete from public.loyalty_devices; delete from public.loyalty_rewards; delete from public.loyalty_stamps; delete from public.loyalty_members; delete from public.loyalty_programs;",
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

const day = (offset: number) =>
  new Date(Date.now() + 8 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const promo = (id: string, title: string, ends: string) =>
  call("manager", "loyalty_save_promo", BRUNCH, id, title, "Come and try it.", null, ends);
const endpoint = "https://fcm.googleapis.com/fcm/send/";
const subscribe = (card: string, address: string) =>
  call("anonymous", "loyalty_subscribe", card, address, "p".repeat(87), "a".repeat(22));

it("shows customers the promos that have not ended", async () => {
  await db.exec("delete from public.loyalty_promos");
  const member = await join("09171234567");
  const id = randomUUID();
  await promo(id, "Family bundle", day(3));
  await promo(id, "Family bundle", day(3));
  await expect(promo(randomUUID(), "Old one", day(-1))).rejects.toThrow("date_passed");
  await expect(
    call("cashier", "loyalty_save_promo", BRUNCH, randomUUID(), "No", "No way.", null, day(1)),
  ).rejects.toThrow("not_allowed");
  const shown = () => call<{ title: string }[]>("anonymous", "loyalty_promos", member.card);
  expect((await shown()).map((item) => item.title)).toEqual(["Family bundle"]);
  await call("manager", "loyalty_remove_promo", BRUNCH, id);
  expect(await shown()).toEqual([]);
});

it("keeps the alert keys set once and gives customers only the public one", async () => {
  const member = await join("09171234567");
  expect(await call("anonymous", "loyalty_push_key", member.card)).toBeNull();
  await call("manager", "loyalty_set_push_key", BRUNCH, "P".repeat(87), "S".repeat(43));
  await call("manager", "loyalty_set_push_key", BRUNCH, "Q".repeat(87), "T".repeat(43));
  expect(await call("anonymous", "loyalty_push_key", member.card)).toBe("P".repeat(87));
});

it("sends a promo once, in batches, to phones that allowed alerts", async () => {
  await db.exec("delete from public.loyalty_promos");
  const member = await join("09171234567");
  await call("manager", "loyalty_set_push_key", BRUNCH, "P".repeat(87), "S".repeat(43));
  await subscribe(member.card, `${endpoint}one`);
  await subscribe(member.card, `${endpoint}two`);
  await expect(subscribe(member.card, "https://evil.example.com/x")).rejects.toThrow(
    "push_unsupported",
  );
  const id = randomUUID();
  await promo(id, "Family bundle", day(3));
  const batch = (after: string | null) =>
    call<{ targets: { endpoint: string; card: string }[]; vapid: { privateKey: string } }>(
      "manager",
      "loyalty_send_batch",
      BRUNCH,
      id,
      after,
    );
  const first = await batch(null);
  expect(first.vapid.privateKey).toBe("S".repeat(43));
  expect(first.targets.map((target) => target.endpoint)).toEqual([
    `${endpoint}one`,
    `${endpoint}two`,
  ]);
  expect(first.targets[0]!.card).toBe(member.card);
  await expect(call("cashier", "loyalty_send_batch", BRUNCH, id, null)).rejects.toThrow(
    "not_allowed",
  );
  await call("manager", "loyalty_push_done", BRUNCH, id, [`${endpoint}one`], true);
  await expect(batch(null)).rejects.toThrow("already_sent");
  const [left] = await db
    .query<{ count: string }>("select count(*) from public.loyalty_devices")
    .then((result) => result.rows);
  expect(Number(left!.count)).toBe(1);
});

it("stops alerts when the card is deleted or moved to a new phone", async () => {
  const member = await join("09171234567");
  await subscribe(member.card, `${endpoint}gone`);
  await call("manager", "loyalty_reissue", BRUNCH, member.id);
  const { rows } = await db.query("select 1 from public.loyalty_devices where member_id = $1", [
    member.id,
  ]);
  expect(rows).toEqual([]);
});

it("lets only the owner set the store's Facebook link, shown on both public pages", async () => {
  const { card: secret } = await join("09171234567");
  const save = (person: Person, url: string) => call(person, "loyalty_save_facebook", BRUNCH, url);
  const shown = (value: string) => call<string | null>("anonymous", "loyalty_facebook", value);

  expect(await shown(token)).toBeNull();
  await expect(save("manager", "https://facebook.com/ricardos")).rejects.toThrow("not_allowed");
  await save("owner", " www.facebook.com/ricardos ");
  expect(await shown(token)).toBe("https://www.facebook.com/ricardos");
  expect(await shown(secret)).toBe("https://www.facebook.com/ricardos");
  expect(await shown(randomUUID())).toBeNull();

  for (const bad of [
    "https://evil.example.com/facebook.com/x",
    "https://facebook.com.evil.example/x",
    "javascript:alert(1)",
    "https://facebook.com/",
  ]) {
    await expect(save("owner", bad)).rejects.toThrow("facebook_invalid");
  }

  expect(await call("owner", "loyalty_facebook_settings", BRUNCH)).toEqual({
    canEdit: true,
    url: "https://www.facebook.com/ricardos",
  });
  expect(await call("manager", "loyalty_facebook_settings", BRUNCH)).toMatchObject({
    canEdit: false,
  });
  await expect(call("cashier", "loyalty_facebook_settings", BRUNCH)).rejects.toThrow("not_allowed");

  await save("owner", "");
  expect(await shown(token)).toBeNull();
});

// ---- logging in again with a mobile number and PIN
type Login = { card?: string; error?: string };
const login = (mobile: string, pin: string) =>
  call<Login>("anonymous", "loyalty_login", token, mobile, pin);
const joinWithPin = async (mobile: string, pin: string) => {
  const value = randomUUID();
  await call("anonymous", "loyalty_join", token, value, "Maria", mobile, true, false, pin);
  return value;
};
const memberCard = (value: string) =>
  call<{ id: string; hasPin: boolean }>("anonymous", "loyalty_card", value);

it("opens the same card with the mobile number and PIN", async () => {
  const value = await joinWithPin("09171110001", "2580");
  expect(await login("0917 111 0001", "2580")).toEqual({ card: value });
  expect((await memberCard(value)).hasPin).toBe(true);
  expect(await login("09171110001", "2581")).toEqual({ error: "pin_wrong" });
  expect(await login("09179999999", "2580")).toEqual({ error: "pin_wrong" });
});

it("refuses a PIN that is not four digits or is easy to guess", async () => {
  for (const pin of ["12", "12345", "abcd"])
    await expect(joinWithPin("09171110002", pin)).rejects.toThrow("pin_invalid");
  for (const pin of ["1234", "0000", "7777"])
    await expect(joinWithPin("09171110002", pin)).rejects.toThrow("pin_weak");
});

it("pauses after five wrong tries, and blocks after fifteen until staff helps", async () => {
  const value = await joinWithPin("09171110003", "2580");
  const id = (await memberCard(value)).id;
  const wrong = () => login("09171110003", "1111");
  const wait = () =>
    db.query("update public.loyalty_members set pin_locked_until = null where id = $1", [id]);
  for (let i = 0; i < 4; i++) expect(await wrong()).toEqual({ error: "pin_wrong" });
  expect(await wrong()).toEqual({ error: "pin_locked" });
  // Even the right PIN waits.
  expect(await login("09171110003", "2580")).toEqual({ error: "pin_locked" });
  for (let round = 0; round < 2; round++) {
    await wait();
    for (let i = 0; i < 5; i++) await wrong();
  }
  await wait();
  expect(await login("09171110003", "2580")).toEqual({ error: "pin_blocked" });

  const fresh = await call<string>("manager", "loyalty_reissue", BRUNCH, id);
  expect((await memberCard(fresh)).hasPin).toBe(false);
  await call("anonymous", "loyalty_set_pin", fresh, "8642");
  expect(await login("09171110003", "8642")).toEqual({ card: fresh });
});

it("lets an older member create a PIN from the open card", async () => {
  const { card: value } = await join("09171110004");
  expect((await memberCard(value)).hasPin).toBe(false);
  expect(await login("09171110004", "2580")).toEqual({ error: "pin_wrong" });
  await call("anonymous", "loyalty_set_pin", value, "2580");
  expect(await login("09171110004", "2580")).toEqual({ card: value });
  await expect(call("anonymous", "loyalty_set_pin", randomUUID(), "2580")).rejects.toThrow(
    "card_gone",
  );
});

it("puts the choice the cashier picked on a free item that asks for one", async () => {
  const option = randomUUID();
  await direct(
    `insert into public.menu_item_options (id, menu_item_id, label, name, extra_price, position)
     select $1, menu_item_id, 'Flavor', 'Ube', 20, 0 from public.menu_item_sizes where id = $2`,
    [option, leche],
  );
  const member = await join("09171234599");
  for (let i = 0; i < 3; i++) await stamped(member.id);
  // Only a priced, active item can go on an order.
  await direct(
    `insert into public.menu_item_branches (menu_item_id, branch_id, status)
     select menu_item_id, $1, 'active' from public.menu_item_sizes where id = $2`,
    [BRUNCH, leche],
  );
  const { rows: items } = await db.query<{ item: string }>(
    "select menu_item_id as item from public.menu_item_sizes where id = $1",
    [leche],
  );
  await call(
    "owner",
    "request_menu_prices",
    randomUUID(),
    items[0]!.item,
    BRUNCH,
    "New price",
    JSON.stringify([{ size_id: leche, price: 60, regular_price: null }]),
  );
  await call("anonymous", "loyalty_claim", member.card, leche);
  const [claim] = await call<{ id: string; sizeId: string }[]>(
    "cashier",
    "loyalty_claims_list",
    BRUNCH,
  );
  expect(claim!.sizeId).toBe(leche);
  const id = randomUUID();
  await expect(
    call("cashier", "loyalty_claim_accept", claim!.id, id, "takeout", ""),
  ).rejects.toThrow("choose_option");
  await call(
    "cashier",
    "loyalty_claim_accept",
    claim!.id,
    id,
    "takeout",
    "",
    JSON.stringify([option]),
  );
  const { rows } = await db.query(
    "select price, options -> 0 ->> 'name' as choice from public.pos_order_lines where order_id = $1",
    [id],
  );
  // Free, extra charge and all.
  expect(rows).toMatchObject([{ price: "0.00", choice: "Ube" }]);
  await direct("delete from public.menu_item_options where id = $1", [option]);
});
