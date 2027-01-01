# Point of Sale: design (first version)

## Why
Every sale is recorded, ingredients come off stock automatically, and the manager hears about shortages.

## What staff do
- **Waiter** (new role): picks dine-in or takeout and a table number, adds dishes, sends the order to the kitchen.
- **Cashier:** does the same at the counter, and takes payment.
- **Manager or owner:** approves cancellations, reads the shortage warnings, sees the day's orders and totals.

An order is: open -> sent to kitchen -> paid, or cancelled. More dishes can be added to an unpaid order and sent again; only the new ones are deducted. A takeout order may be paid before or after sending, but paying sends anything not yet sent, so nothing is paid without being deducted.

## Prices
- A dish uses the branch's newest approved price. No approved price, or not available in the branch: it cannot be sold.
- The price is copied onto the order, so later price changes do not alter old orders.
- Menu prices already include VAT when the restaurant is VAT-registered. A non-VAT restaurant shows no VAT.

## Stock
- Deducted when the order is sent to the kitchen, using the approved recipe (and packaging for takeout).
- Taken from the ingredient's usual storage location, then from other locations in the branch.
- **Shortage:** the sale still goes through. Stock stops at zero, and the missing amount goes on a warning list with the order, ingredient and time. The manager marks a warning as checked.
- **No recipe, or an inactive ingredient:** the sale goes through with a warning.

## Cancellations
- Dishes not yet sent: removed freely.
- Dishes already sent, paid or not: need a reason and a manager's or owner's approval, given from their own login. The order cannot be paid while a request is waiting. If rejected, the dishes stay on the order. The person asking cannot approve it, except the owner.
- When approving, the manager says whether the food was already prepared. Not prepared: ingredients go back to stock. Prepared: they stay used.
- A cancelled paid order records the money to be returned. Nothing is ever deleted; each step is in the audit log.

## Senior citizen and PWD discount
- The cashier marks the dishes the cardholder will eat and enters their name and ID number. Companions' dishes get no discount.
- One statutory discount per dish, even if the person is both senior and PWD.
- Statutory price: VAT-registered = price / 1.12 x 0.80; non-VAT = price x 0.80.
- **Bundle (combo) and promo dishes:** compare the promo price with the statutory price worked out on the **regular** price, and charge the lower. Never both.
  - Bundle: regular price = the total of its dishes' current prices.
  - Promo dish: marked as promo, with a regular price for each size and branch. It is submitted and approved together with the selling price (builder's call, same as other prices).
  - A bundle can be sold only when every dish in it has an approved price in that branch (builder's call).
- The receipt shows which was applied.

## Payment and receipt
- Cash (amount received, change) or GCash (reference number required). One method, full amount.
- A printable order slip. **It is not an official BIR receipt**; keep issuing your official receipts.

## Not in this version
Delivery orders, split payment, other promo codes or discounts, working offline, end-of-shift cash count, a kitchen screen, and replacing the dashboard's sample data.

## Approaches
1. **Shortages:** (a) stop stock at zero and record the shortage, or (b) let stock go negative. Chosen: (a), because negative stock would distort average cost.
2. **Where the rules live:** (a) database functions, as inventory and purchasing already do, or (b) in the screens. Chosen by the builder: (a), so two devices cannot spend the same stock or skip an approval.

## Constraints
- Roles and branches are enforced in the database. Pressing a button twice must not record twice.
- Dates and "today" use Asia/Manila. Screens work on phones.
- Each rule gets an automated test. Nothing is applied to the live database by this work.
- The database will be the owner's own Supabase account, not Lovable. So new database changes are added as files in `drizzle/migrations`, and the "ask Lovable" rule in `AGENTS.md` is updated to say so.
- Moving to Supabase is a separate task, done before first use: create the project, apply all database files in order, create the two private file stores (`purchase-documents`, `menu-images`), turn off public sign-up, put the new connection settings in `.env`, create the logins, and copy over any real data.

## Builder's choices
Table layout, screen layout, order numbering (continuous, like other documents).
