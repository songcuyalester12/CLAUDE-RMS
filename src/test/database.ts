import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";

export const BRUNCH = "8d3c2e74-51aa-4f0b-8f86-2b9e4d6c3b01";
export const RICARDOS = "8d3c2e74-51aa-4f0b-8f86-2b9e4d6c3b02";
export const RESTAURANT = "5b1f6a52-0c1e-4c53-9a3e-6f2d8b7c1a01";

export const people = {
  owner: randomUUID(),
  manager: randomUUID(),
  secondManager: randomUUID(),
  administrator: randomUUID(),
  custodian: randomUUID(),
  purchasing: randomUUID(),
  cashier: randomUUID(),
  kitchen: randomUUID(),
  otherCustodian: randomUUID(),
  otherManager: randomUUID(),
};
export type Person = keyof typeof people;

const staff: [Person, string, string][] = [
  ["owner", "owner", BRUNCH],
  ["manager", "manager", BRUNCH],
  ["secondManager", "manager", BRUNCH],
  ["administrator", "administrator", BRUNCH],
  ["custodian", "inventory", BRUNCH],
  ["purchasing", "purchasing", BRUNCH],
  ["cashier", "cashier", BRUNCH],
  ["kitchen", "kitchen", BRUNCH],
  ["otherCustodian", "inventory", RICARDOS],
  ["otherManager", "manager", RICARDOS],
];

/**
 * Runs the real migrations in a private in-memory database and adds one employee per role.
 * Nothing here touches the restaurants' data.
 */
export async function createTestDatabase(): Promise<PGlite> {
  const db = new PGlite();
  // The parts of the hosted database that the migrations expect to find.
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage;
    grant usage on schema auth, storage, public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table storage.objects (bucket_id text, name text, owner_id text, unique (bucket_id, name));
    create function storage.foldername(name text) returns text[] language sql immutable as
      $$ select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1] $$;
    alter table storage.objects enable row level security;
    grant select, insert, update, delete on storage.objects to authenticated;
  `);
  const folder = path.resolve("drizzle/migrations");
  for (const file of readdirSync(folder)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    await db.exec(readFileSync(path.join(folder, file), "utf8"));
  }
  for (const [person, role, branch] of staff) {
    const id = people[person];
    await db.query("insert into auth.users (id) values ($1)", [id]);
    await db.query("insert into public.employee_profiles (id, full_name) values ($1, $2)", [
      id,
      person,
    ]);
    await db.query("insert into public.user_roles values ($1, $2)", [id, role]);
    await db.query(
      "insert into public.user_branch_assignments (user_id, branch_id) values ($1, $2)",
      [id, branch],
    );
  }
  return db;
}

/** Runs one statement exactly as the app does for that person: their role, their row level security. */
export async function runAs<T>(
  db: PGlite,
  person: Person | "anonymous",
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('test.uid', $1, true)", [
      person === "anonymous" ? "" : people[person],
    ]);
    await tx.exec(`set local role ${person === "anonymous" ? "anon" : "authenticated"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
