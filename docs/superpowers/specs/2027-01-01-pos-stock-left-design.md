# How many are left, on the POS menu

Why: the cashier must see what can still be sold, and must not sell more than that.

Approaches: (A) compute from Inventory and recipes; (B) a daily count typed per dish. The owner picked A.

- Each dish shows the servings its ingredients can still make. 0 shows "Sold out".
- Adding or sending more than that is refused, in the database as well as on screen.
  This replaces the earlier "sell when stock is short and warn the manager" rule.
- My calls: no number (and no limit) for a dish without a recipe, or whose ingredients were never
  stocked at the branch or are deactivated. Takeout and delivery count takeout packaging.
  An order can always be cut down. Shared ingredients are checked together when saved and sent.
