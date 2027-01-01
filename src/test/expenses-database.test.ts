// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, runAs, type Person } from "./database";

let db: PGlite;

interface Listed {
  expenses: Record<string, unknown>[];
  drawer: Record<string, unknown>[];
}

async function call<T>(person: Person, name: string, ...args: unknown[]) {
  const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as result`;
  const [row] = await runAs<{ result: T }>(db, person, sql, args);
  return row!.result;
}

const add = (
  person: Person,
  over: { id?: string; amount?: number; category?: string; receipt?: string | null } = {},
) =>
  call(
    person,
    "save_expense",
    over.id ?? randomUUID(),
    BRUNCH,
    "2026-12-15",
    over.category ?? "electricity",
    over.amount ?? 2500.5,
    "bank",
    "Meralco December",
    over.receipt ?? null,
  );

const list = (person: Person, from = "2026-12-01", to = "2026-12-31") =>
  call<Listed>(person, "list_expenses", BRUNCH, from, to);

beforeAll(async () => {
  db = await createTestDatabase();
}, 60_000);

beforeEach(async () => {
  await db.exec("delete from public.expenses; delete from storage.objects;");
});

it("records an expense once, even when sent twice", async () => {
  const id = randomUUID();
  await add("manager", { id });
  await add("manager", { id });
  const { expenses } = await list("owner");
  expect(expenses).toMatchObject([
    {
      id,
      spentOn: "2026-12-15",
      category: "electricity",
      amount: 2500.5,
      method: "bank",
      note: "Meralco December",
      receiptPath: null,
      cancelled: null,
    },
  ]);
  expect((await list("owner", "2027-01-01", "2027-01-31")).expenses).toEqual([]);
});

it("keeps a cancelled expense, with its reason", async () => {
  const id = randomUUID();
  await add("manager", { id });
  await expect(call("manager", "cancel_expense", id, " ")).rejects.toThrow("reason_required");
  await call("manager", "cancel_expense", id, "Typed twice");
  expect((await list("manager")).expenses).toMatchObject([{ id, cancelled: "Typed twice" }]);
});

it("lists cash taken from the drawer", async () => {
  const shift = randomUUID();
  await call("cashier", "open_pos_shift", shift, BRUNCH, 500);
  await call("cashier", "add_pos_cash_out", randomUUID(), shift, 120, "Ice");
  const day = (await db.query<{ d: string }>("select public.manila_today()::text as d")).rows[0]!.d;
  expect((await list("manager", day, day)).drawer).toMatchObject([{ amount: 120, reason: "Ice" }]);
});

it("takes a receipt only from the branch's own files", async () => {
  const path = `${BRUNCH}/receipt.jpg`;
  await expect(add("manager", { receipt: path })).rejects.toThrow("receipt_missing");
  await db.query(
    "insert into storage.objects (bucket_id, name, owner_id) values ('purchase-documents', $1, $2)",
    [path, people.manager],
  );
  await add("manager", { receipt: path });
  expect((await list("manager")).expenses).toMatchObject([{ receiptPath: path }]);
});

it("refuses bad input and staff without the permission", async () => {
  await expect(add("cashier")).rejects.toThrow("not_allowed");
  await expect(list("cashier")).rejects.toThrow("not_allowed");
  await expect(add("manager", { amount: 0 })).rejects.toThrow("amount_required");
  await expect(add("manager", { amount: 10.123 })).rejects.toThrow("amount_required");
  await expect(add("manager", { category: "toys" })).rejects.toThrow("category");
});
