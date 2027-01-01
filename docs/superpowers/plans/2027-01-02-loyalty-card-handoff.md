# Loyalty card: where we stopped (2027-01-02, 1:31 AM Manila)

Spec approved by the owner: ../specs/2027-01-02-loyalty-card-design.md
Work on branch `rrms-fixes`. No loyalty code is written yet. Next: part 1, test first.

## Notes from reading the code
- Do not change payment. Attach a card to an order (before payment, or the same day after);
  a stamp counts only while the order is paid, not cancelled, and net total >= the minimum.
  Work the balance out when asked, so voids and refunds correct it by themselves.
- Redeem: cashier adds the free item, then taps Redeem, which makes that line free. This differs a
  little from the spec's "adds it": tell the owner. Check `pos_price_lines` (latest in 0025):
  set `regular_price` too, or a discount could price the free line again.
- Merge and split move lines between orders, and unsent lines get deleted: no foreign key to a
  line; cascade on order id; count a redemption only while its line exists and is not cancelled.
- Customer calls are anonymous functions, like `public_menu` / `public_order` (0018).
- Staff calls use `require_purchase_permission`; add a `loyalty` module (role_modules, modules.ts).
- No QR library in package.json; one is needed to show the card and store codes.
- Counter computer has no camera: finding a card by mobile number must work.
- Customers and members: per restaurant. Next migration is 0028.
