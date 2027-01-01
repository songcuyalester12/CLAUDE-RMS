# Ricardo’s Restaurant Command Center

Build a modern, responsive restaurant management web application named Ricardo's Restaurant Management System (RRMS).




PROJECT OBJECTIVE




The primary purpose of this system is to reduce restaurant operational leakages, prevent unrecorded sales, control inventory, monitor food costs, manage purchasing, and improve profitability.




The system must eventually support multiple restaurant branches.




DESIGN REQUIREMENTS




Professional, modern, clean interface.

Use a dark charcoal, white, and orange color scheme.

Collapsible sidebar navigation.

Responsive for desktop, tablet, and mobile devices.

Use Philippine Peso (PHP / ₱) for all monetary values.

Use Asia/Manila timezone.

Use kilograms, grams, liters, milliliters, and pieces for inventory measurements.

Make the interface simple enough for employees with limited computer experience.




SIDEBAR MODULES




Dashboard

Point of Sale

Menu Management

Inventory

Purchasing

Suppliers

Stock Receiving

Stock Transfers

Recipe Management

Food Costing

Wastage

Employee Meals

Expenses

Cash Reconciliation

Reports

Employee Management

Audit Logs

Settings




OWNER DASHBOARD




Create a professional dashboard displaying:




Today's gross sales

Today's net sales

Monthly sales

Total expenses

Actual food cost percentage

Target food cost percentage

Estimated operating profit

Cash shortages

Inventory discrepancies

Pending purchase approvals

Total wastage cost

Cancelled and voided transactions




Include charts for:




Daily sales trends

Monthly sales trends

Actual versus target food cost

Expense breakdown

Best-selling menu items




Include a recent alerts section showing sample notifications for:




Low inventory

Missing ingredients

Cash discrepancies

Excessive food wastage

Unusual purchase prices

Pending purchase requests




Include a branch selector and date range filter.




FUTURE USER ROLES




Prepare the interface for these user roles:




Owner

Administrator

Restaurant Manager

Cashier

Purchasing Officer

Inventory Custodian

Kitchen Staff




DEVELOPMENT INSTRUCTIONS




For this first version, build only the application layout, owner dashboard, sidebar navigation, and placeholder pages for the remaining modules.




Use realistic but clearly labeled demonstration data.




Do not implement the production database, authentication, payment processing, AI integrations, or complex backend functionality yet.




Do not use external paid APIs.




Make the application modular, scalable, and easy to maintain so that additional features can be developed individually in future prompts.




Prioritize a polished, functional, and easy-to-understand dashboard without unnecessary animations.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/ba58917d-f937-4978-af32-588868d0e2c2).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
