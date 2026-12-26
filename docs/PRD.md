# Product requirements and MVP scope
AenexTech · for Agya Nie · Living document, last updated 26 December 2026

## Goal
One system on the shop network that shows what was sold, what was paid, what is in stock and who owes what.

## Users
Super admin, admin, accounts, sales person, distributor (delivery staff), customer.

| Task | Super admin | Admin | Accounts | Sales |
|---|---|---|---|---|
| Create orders, customers | yes | yes | no | yes |
| Manage products and stock | yes | yes | no | view only |
| Receive payments, expenses, cash count | yes | no | yes | no |
| Record returns | yes | no | no | yes |
| Approve returns, credit, manual payments, counts | yes | yes | no | no |
| Process refunds | yes | no | yes | no |
| Release delivery / collected goods | both | delivery | no | collected |
| Manage users | all | all except admins | no | no |
| Change debtor colour periods | yes | no | no | no |

Distributors see their own deliveries; customers see their own orders and receipts.

## Included
- Login, roles, password change, login history, audit log
- Staff and customer accounts
- Products (single plus pack, crate or box), retail and wholesale prices, stock history, low-stock labels
- Customers, suppliers, fully paid purchases
- Orders, invoices, receipts; cash, Paystack and approved manual payments; part payments
- Credit limits, colour flags, statements, repayments, debts from before the system
- Deliveries, empties and deposits, returns within 3 days (expired or wrong product)
- Cash, mobile money, Paystack and bank balances, expenses, cash counts
- Excel and PDF reports including employee activity and estimated profit
- Encrypted backups to the PC and pendrive

## Core flows
1. Walk-in: order → pay at accounts → receipt → goods released.
2. Delivery: order → payment or credit → release and assign → confirm on return.
3. Credit: order → limit check → approval if needed → repayment, oldest first.
4. Purchase: record goods → stock and account balance update.
5. Close of day: count → second-person approval.
6. Return: sales records → admin approves → accounts refunds.

## Left out or not finished
| Item | Status |
|---|---|
| Cloud backup | Requested; built but not switched on (Google sign-in blocked). Outstanding |
| Supplier credit (creditors) | Requested; deferred by agreement |
| Tax and GRA e-invoicing | Deferred by agreement |
| Several branches | Later; records already carry a branch |
| Customer access away from the shop | Later |
| Expiry alerts, barcodes, discounts, cancelling purchases, payroll | Not in MVP |
| Recording distributor empties into deposits | Manual: sales records, admin approves, accounts refunds |

## Before go-live
Practice day, restore test, printer and device tests, Paystack live key check, review of library security
warnings (`npm audit`), staff training, opening stock, debts and balances.

## Changes
New features beyond this scope are agreed and priced separately.
