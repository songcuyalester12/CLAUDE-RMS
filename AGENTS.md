<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** The owner moved the database to their own Supabase account, so
  Lovable no longer manages it. Add a new file in `drizzle/migrations` (never edit
  one already applied) and apply the files in order, one per transaction.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

# RRMS architecture

- Restaurants, branches, tax and targets live in the database and are edited in Settings; no screen hard-codes them, so the system can be reused by other restaurants.
- `src/config/modules.ts` is the single list behind the sidebar, page titles and placeholders; which roles open a module is the `role_modules` table, so screens and database policies cannot disagree.
- Each module's code goes in `src/features/<module>/`; its route file in `src/routes/_authenticated/` stays thin, so modules can be built one at a time.
- Screens read data through one service file per feature, so demo data can be swapped for the database without UI changes. Demo figures are generated in code and never saved to the database.
- Days are `YYYY-MM-DD` strings in Asia/Manila via `src/lib/dates.ts`; money and quantities are written via `src/lib/format.ts`, so every device shows the same values.
- Every new business table has a `branch_id` and policies built on `branch_id in (select my_branch_ids())` and `(select can_use_module('<module id>'))`, because hiding a menu is not access control. "View as" is only a preview for the owner.
- Employees, roles and branch assignments change only through the database functions (`register_employee`, `update_employee`, ...), which check the caller and write the audit entry; no table grants for direct writes.
- Audit entries are written by triggers or `write_audit_log` inside the database, never by the browser, so an action cannot skip its log. App roles get no insert, update or delete on `audit_logs`.
- Sign-in is Lovable Cloud auth with sign-up disabled. Usernames map to a non-deliverable address in `src/lib/login.ts` because some staff have no email.
- `my_role()` is null for deactivated accounts and temporary passwords, which closes every policy at once.
- Stock changes only through `post_stock_movement` in the database, called with a unique source key; balances and average costs are sums of `stock_movements`, never stored, so no screen or module can drift from the ledger. Receiving, transfers, recipes and wastage must use it too.
- What a role may do inside a module is the `role_permissions` table (`can_do()` in the database, `can()` on screen), so both sides follow one list. Costs and blind-count expectations are left out of table grants and returned only by functions that check the caller.
- Database rules are tested in `src/test/*-database.test.ts`, which replay `drizzle/migrations` in an in-memory Postgres (PGlite), so access and ledger rules are checked without touching real data.
- Purchasing tables (suppliers, requests, orders, receipts, payments) have no grants or policies for app roles; screens use only the checked database functions, because rows hold prices some roles may not see.
- A posted `stock_receipts` row is also the supplier's bill, and what is owed is its total minus paid payments, never stored, so stock, bills and payments cannot drift apart. Payments never post to stock or expenses.
- Who may approve money is the `approval_limits` table through `can_approve_amount`; a missing row means no approval right. Document numbers come from `next_document_number`, so refused forms leave no gaps.
- `src/lib/database.ts` is the one place that calls database functions and turns their error codes into sentences.
- Point of sale orders, payments and cancellations change only through the `*_pos_*` database functions; stock leaves when an order is sent to the kitchen, and a shortage is recorded in `pos_warnings` instead of blocking the sale.
- The kitchen screen reads `kitchen_board`; a dish is ready only through `kitchen_set_ready`, and `menu_categories.station` decides whether the kitchen, the bar or nobody makes it.
