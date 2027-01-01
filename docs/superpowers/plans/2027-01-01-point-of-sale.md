# Point of Sale Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Waiters and cashiers record orders; sending them deducts stock; cashiers take payment; managers approve cancellations and see shortages.

**Architecture:** All rules are `security definer` Postgres functions with no table grants for app roles (like purchasing). Screens in `src/features/pos/` call them through one service file and `call()` in `src/lib/database.ts`.

**Tech Stack:** TanStack Start, React Query, Supabase/Postgres, PGlite + Vitest.

**Spec:** docs/superpowers/specs/2027-01-01-pos-design.md

## Global Constraints
- New database changes are new files in `drizzle/migrations/` with a journal entry and snapshot. Nothing is applied to a live database. When they are applied, run **one file per transaction** (a new role cannot be used in the transaction that adds it).
- Every function checks permission, module `point-of-sale` and branch; revoke from `public, anon`, grant to `authenticated`. Every new table has `branch_id`, RLS on, no app-role grants, and `_is_number` checks on numeric columns.
- Client-supplied ids make every write safe to repeat. Business dates use `manila_today()`.
- Stock changes only through `post_stock_movement`.
- Errors are short codes, worded in `src/lib/database.ts`.
- New function signatures are added by hand to `src/integrations/supabase/types.ts` (regenerate after the Supabase move).
- Each task: failing test, see it fail, implement, `bunx vitest run` and `bunx tsc --noEmit` pass, commit and push to `rrms-fixes`.

## Review Focus
1. Double tap or two devices sending one order: stock is deducted once.
2. Several servings share an ingredient and stock covers only part: deducted to zero, shortage equals the rest exactly.
3. A recipe quantity that rounds to 0 at 4 decimals: skipped, no error.
4. Price changed or dish turned unavailable after ordering: the order keeps its price and can still be sent and paid.
5. Cash received below the total: refused, and nothing is sent or deducted.

## File structure
- `drizzle/migrations/0009..0014_*.sql`: one per task 1 to 6.
- `src/test/pos-database.test.ts`: all database rules (helpers copied in style from `recipes-database.test.ts`).
- `src/features/pos/`: `pos-service.ts`, `pos-page.tsx`, `menu-picker.tsx`, `order-panel.tsx`, `payment-dialog.tsx`, `order-slip.tsx`, `manager-page.tsx`.

### Task 1: Waiter role and permissions
**Files:** `0009_waiter_role.sql` (only `alter type public.app_role add value if not exists 'waiter'`), `0010_pos_access_and_promo.sql`, `src/config/roles.ts` (`{ id: "waiter", name: "Waiter" }`), `src/features/access/access.ts` (add actions).
**Produces:** permissions `pos.order` (owner, manager, cashier, waiter), `pos.pay` (owner, manager, cashier), `pos.manage` (owner, manager); `role_modules` row waiter/point-of-sale.
- [ ] Test `registers a waiter who can open only the point of sale and the dashboard's public parts`: owner calls `register_employee(..., 'waiter', [BRUNCH])`; `can_do('pos.order')` true, `can_do('pos.pay')` false, `can_use_module('inventory')` false.
- [ ] Implement; check `can_grant_access` lets owner and administrator grant `waiter`.

### Task 2: Promo prices
**Files:** `0010_pos_access_and_promo.sql`, `src/features/menu/{price-form,price-list,menu-service}.ts(x)`.
**Produces:** column `menu_price_lines.regular_price numeric(12,2)` (null = not promo); `menu_regular_price(_size_id uuid, _branch_id uuid) returns numeric`; `request_menu_prices` accepts `[{size_id, price, regular_price}]`.
- [ ] Tests: `keeps a promo regular price through approval` (price 90, regular 112); `refuses a regular price not above the price` → `regular_price_low`; `refuses a regular price on a combo` → `not_allowed_for_combo`; changing only the regular price is not `price_unchanged`.
- [ ] Implement with `create or replace` of `request_menu_prices` and `menu_price_snapshot`; price form gets a "Promo" switch that shows "Regular price".

### Task 3: Orders
**Files:** `0011_pos_orders.sql`.
**Produces:** tables `pos_orders` (id, number from `next_document_number('pos_order')`, reference `OR-000001`, branch_id, order_type `dine_in|takeout`, table_no, status `open|paid|cancelled`, created_by) and `pos_order_lines`, **one row per serving** (id, order_id, branch_id, size_id, price, regular_price, is_combo, sent_at, cancelled_at). Functions:
`pos_menu(_branch_id) returns jsonb` (sellable sizes with price, regular price, add-ons);
`save_pos_order(_id, _branch_id, _order_type, _table_no, _lines jsonb /* [{id, size_id}] unsent servings */) returns jsonb {reference, status}`;
`get_pos_order(_id) returns jsonb`; `open_pos_orders(_branch_id) returns jsonb`.
Rules: new line copies current price; existing line keeps it; unsent lines missing from `_lines` are deleted; sent lines are untouched. Combo `regular_price` = sum of component current prices x quantity; any component without a price → `not_sellable`. Dish needs approved price, active status and matching dine_in/takeout → else `not_sellable`. Dine-in needs `table_no` → `table_required`.
- [ ] Tests: `copies the price and keeps it after a price change` (Review Focus 4); `refuses an unpriced dish`; `prices a bundle's regular price from its dishes`; `sends the same form once`; `hides another branch's orders`.

### Task 4: Send to kitchen and stock
**Files:** `0012_pos_stock.sql`.
**Consumes:** `menu_item_usage(_size_id, _takeout, _at)`.
**Produces:** `send_pos_order(_order_id) returns jsonb {sent, warnings}`; table `pos_warnings` (id, branch_id, order_id, line_id, ingredient_id null, kind `shortage|no_recipe|inactive`, quantity, checked_by, checked_at).
Algorithm: lock the order; for each unsent line set `sent_at`, take usage (catch `no_recipe` → warning); round need to 4 decimals, skip 0; take from the ingredient's usual location, then other active locations, each `min(there, need)` with source key `sale:<line>:<ingredient>:<location>`; remainder → `shortage` warning. Process ingredients in id order.
- [ ] Tests: `deducts a sent dish once` (send twice; Review Focus 1); `stops at zero and records the shortage` (stock 0.3, two servings needing 0.2 → stock 0, shortage 0.1; Review Focus 2); `uses other locations before reporting a shortage`; `sells a dish without a recipe and warns`; `skips a quantity that rounds to zero` (Review Focus 3); `takes takeout packaging only for takeout`.

### Task 5: Discount and payment
**Files:** `0013_pos_payment.sql`.
**Produces:** `quote_pos_order(_order_id, _cardholders jsonb) returns jsonb {lines:[{id, amount, vat, applied: 'none'|'promo'|'statutory'}], subtotal, discount, vat, total}`;
`pay_pos_order(_order_id, _method 'cash'|'gcash', _received numeric, _reference text, _cardholders jsonb) returns jsonb {reference, total, change}`.
`_cardholders`: `[{name, id_number, kind: "senior"|"pwd", line_ids: [uuid]}]`.
Per line: base = `regular_price` if set else `price`; statutory = round(vat ? base / (1 + rate/100) * 0.80 : base * 0.80, 2); marked line pays `least(price, statutory)`; `applied` = statutory only when statutory < price. VAT of other lines = round(amount * rate / (100 + rate), 2); statutory lines 0; non-VAT always 0.
- [ ] Tests, exact values: VAT 112 → 80; non-VAT 100 → 80; promo 90 regular 112 → 80 statutory; promo 70 regular 112 → 70 promo. `refuses the same line for two cardholders` → `one_discount`; `requires name and ID` → `card_required`; `refuses short cash and deducts nothing` (Review Focus 5); `gcash needs a reference` → `reference_required`; paying sends unsent lines first; waiter gets `not_allowed`; paying twice returns the first result.

### Task 6: Cancellations, warnings and the day
**Files:** `0014_pos_cancellations.sql`, `src/features/audit/describe-entry.ts`.
**Produces:** table `pos_cancellations`; `request_pos_cancel(_id, _order_id, _line_ids uuid[], _reason)`; `review_pos_cancel(_id, _approve boolean, _prepared boolean, _note)`; `pos_manager_overview(_branch_id) returns jsonb {waiting, warnings, paid:{count, cash, gcash, refunds}}`; `check_pos_warning(_id)`.
Rules: only sent lines; approval needs `pos.manage`, not own request except owner; a waiting request blocks payment → `cancel_waiting`. Not prepared → reverse each `sale:<line>:%` movement (if the ingredient or location is inactive, warn instead); prepared → stock stays. Line gets `cancelled_at`; all lines cancelled → order `cancelled`; paid order records `refund_amount`. Write audit entries through `log_stock_action`.
- [ ] Tests: `returns stock only when not prepared`; `stops a manager approving their own request`; `blocks payment while waiting`; `leaves the order unchanged on rejection`; `records the refund on a paid order`.

### Task 7: Order screen and payment
**Files:** `src/features/pos/*` (all but manager page), `src/routes/_authenticated/point-of-sale.tsx`, `src/lib/database.ts` (messages), `types.ts`.
**Produces:** `posMenuQuery(branchId)`, `openOrdersQuery(branchId)`, `orderQuery(id)` with zod schemas matching Tasks 3 to 6; pure `groupLines(lines)` grouping servings by size, price and state.
- [ ] Test `src/test/pos-lines.test.ts`: three servings of one dish, one sent → two groups with counts 1 and 2.
- [ ] Build with the shared components (`panel`, `form-dialog`, `confirm-dialog`); works at phone width; Pay is hidden without `pos.pay`; slip prints with `window.print()` and says "This is not an official receipt".

### Task 8: Manager screen and wrap-up
**Files:** `src/features/pos/manager-page.tsx` (tab on the same route, needs `pos.manage`), `AGENTS.md` (Database rule: add files in `drizzle/migrations`, apply one per transaction), `roadmap.md`.
- [ ] Approve/reject with a "Was it already prepared?" choice; warnings with "Checked"; today's paid count and cash, GCash, refund totals.
- [ ] Run `bunx vitest run`, `bunx tsc --noEmit`, `bun run build`, `bunx prettier --check` and `bunx eslint` on changed files; open each screen in a browser if possible, and say what could not be checked.
