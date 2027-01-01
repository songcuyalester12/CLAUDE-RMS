# RRMS roadmap

## Done
- [x] Phase 1: layout, sidebar, owner dashboard, placeholder pages (demo data)

## Phase 2: database foundation and user access
- [x] Tax settings (VAT / non-VAT) and separate sales, discounts, refunds, taxes, net revenue on the dashboard
- [x] Turn on Lovable Cloud
- [x] Tables: restaurants, branches, employee profiles, user roles, branch assignments, restaurant settings, audit logs
- [x] Employee login, no public sign-up
- [x] Role and branch permissions enforced in the database and server
- [x] Settings: add, edit, deactivate restaurants and branches; names; tax
- [x] Employee Management: create accounts, roles, branch assignments
- [x] Audit Logs page, read-only for everyone, hidden from ordinary employees
- [x] Closing summary: features, database structure, security policies, limitations
- [ ] Owner opens the password email and logs in for the first time (waits on: the owner)
- [ ] Move to a paid plan before daily use, so the database does not pause (waits on: the owner)

## Phase 3: ingredients and inventory
- [x] Database: ingredients, storage locations, permanent stock ledger, requests, counts, permissions
- [x] Automated tests: calculations, conversions, branch isolation, duplicates, unauthorized access
- [x] Inventory pages: stock, ingredients, movements, counts, approvals, storage locations
- [x] Audit log entries for inventory actions
- [x] Closing summary: features, database changes, tests, limitations
- [ ] Owner enters the real ingredients and opening stock (waits on: the owner)

## Phase 4: purchasing, suppliers and receiving
- [x] Database: suppliers, requests, orders, deliveries, bills, payments, approval limits
- [x] Automated tests: approvals, partial deliveries, conversions, average cost, duplicates, balances, branch isolation, unauthorized access
- [x] Suppliers, prices, bills and payments pages
- [x] Purchase requests, orders, approvals and purchasing dashboard
- [x] Stock receiving pages with document photos
- [x] Purchasing rules in Settings (owner changes approval limits anytime), audit log wording
- [x] Owner can change an order anytime before delivery, effective at once
- [x] Closing summary: features, database changes, tests, limitations
- [ ] Owner enters the real suppliers and first purchases (waits on: the owner)

## Phase 5: recipes, menu, portion control and food costing
- [x] Database: menu, prices, recipes with versions, batches, portion checks, cost snapshots
- [x] Automated tests: conversions, batches, yield, costing, versions, price updates, duplicates, unauthorized access
- [ ] Menu Management pages
- [ ] Recipe Management pages: recipes, batches, portion checks, approvals
- [ ] Food Costing dashboard and item costs
- [ ] Settings for portion and batch limits, audit log wording
- [ ] Walkthrough as owner, manager and kitchen staff on computer and phone
- [ ] Closing summary: features, database changes, tests, limitations

## Phase 6: point of sale
- [x] Orders, send to kitchen with stock deduction, cash and GCash, senior and PWD discount, promo prices, cancellations with manager approval, waiter role, order slip
- [ ] Move to the owner's own Supabase account before first use (waits on: the owner)

## Later
- [ ] Open the system to other restaurant owners, each seeing only their own data
