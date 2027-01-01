# Reports page: sales

## Why
The owner wants to see how the business is doing.

## Approaches
1. **One database function per period (chosen).** Correct totals from the same rows as the daily report; one request.
2. Add up the sales download in the browser. No database change, but heavy over long periods and easy to get out of step.

## Rules
- Owner and manager only. Days are Manila days; a sale counts on the day it was paid.
- Shows total sales, paid orders, average, cancellations, payments by method, discounts, service charge, refunds, sales per day, best sellers (by number sold) and sales per cashier. Download for Excel.
- At most a year and a day at a time.

## Not included
Profit, comparing branches side by side, inventory and wastage reports.
