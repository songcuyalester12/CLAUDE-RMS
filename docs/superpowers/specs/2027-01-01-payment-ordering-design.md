# Payment and ordering features

Asked for on 2027-01-01: "For payment and ordering. Add all of this in our existing setup."
The list is the Payment and Ordering tables of the "RRMS feature list".

## Payment decisions
- One bill, many payments (`pos_payments`): covers mixed and equal splits. Methods: cash, GCash, Maya, QR Ph, card. All but cash need a reference.
- Split by dish moves the chosen dishes to a new order, so discounts, receipts, kitchen and refunds work unchanged.
- Manager discount: set by a manager from their own login, with a reason. A dish takes the lowest of its price, the senior/PWD price and the manager price. Nothing is ever stacked.
- Service charge: off (0%) until a manager sets it; dine-in only; added after discounts; refunded in proportion. VAT on it is not computed (accountant to confirm).
- Refund after payment already exists (cancel a paid dish, manager approves). Only the label changes.

## Ordering decisions
- Kitchen notes per serving; quantity buttons; add-ons are menu items of kind `add_on`, attached to a dish serving.
- Move table: change the table number. Merge: move another open order's dishes into this one.
- Table map: table count set by a manager.
- Sold out: a per-branch switch that stops new orders of that size.
- Delivery: a third order type with name, phone, address and rider.
- Customer QR ordering: customers send a request; staff accept it before it becomes an order.
