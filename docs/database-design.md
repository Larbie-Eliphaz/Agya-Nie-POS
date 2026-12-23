# Database design

Each phase adds its tables in a new numbered file in db/migrations.

| Phase | Main tables |
|---|---|
| 0 | branches |
| 1-2 | users, roles, sessions, employees, audit_logs |
| 3 | products, categories, units, prices, stock_batches, stock_movements, empties |
| 4-5 | customers, suppliers, purchases, purchase_items |
| 6-8 | orders, order_items, invoices, payments, payment_allocations, deposits, deliveries |
| 9-10 | credit_terms, accounts, expenses, reconciliations |

Rules: UUID keys, money as numeric(12,2) in GHS, times as timestamptz (Ghana is UTC+0),
branch_id on business records, no deleting financial history.
