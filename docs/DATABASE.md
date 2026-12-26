# Database schema and data dictionary
AenexTech · Agya Nie POS

PostgreSQL. Schema changes are numbered files in `db/migrations`. Money is `numeric(12,2)`; times are `timestamptz`.

## Entity relationships

```mermaid
erDiagram
  direction LR
  branches ||--o{ users : "branch_id"
  branches ||--o{ stock_movements : "branch_id"
  branches ||--o{ purchases : "branch_id"
  branches ||--o{ orders : "branch_id"
  branches ||--o{ account_entries : "branch_id"
  branches ||--o{ cash_counts : "branch_id"
  users ||--o{ sessions : "user_id"
  users ||--o{ audit_logs : "target_id"
  users ||--o{ audit_logs : "user_id"
  users ||--o{ stock_movements : "user_id"
  users ||--o{ purchases : "user_id"
  users ||--o{ orders : "approved_by"
  users ||--o{ orders : "created_by"
  users ||--o{ payments : "approved_by"
  users ||--o{ payments : "received_by"
  users ||--o{ deliveries : "assigned_by"
  users ||--o{ deliveries : "distributor_id"
  users ||--o{ account_entries : "user_id"
  users ||--o{ cash_counts : "approved_by"
  users ||--o{ cash_counts : "counted_by"
  users ||--o{ returns : "approved_by"
  users ||--o{ returns : "created_by"
  users ||--o{ login_history : "user_id"
  products ||--o{ product_units : "product_id"
  products ||--o{ stock_movements : "product_id"
  products ||--o{ purchase_items : "product_id"
  products ||--o{ order_items : "product_id"
  customers ||--o{ users : "customer_id"
  customers ||--o{ orders : "customer_id"
  suppliers ||--o{ purchases : "supplier_id"
  purchases ||--o{ purchase_items : "purchase_id"
  orders ||--o{ order_items : "order_id"
  orders ||--o{ payments : "order_id"
  orders ||--o{ deliveries : "order_id"
  orders ||--o{ returns : "order_id"
  order_items ||--o{ return_lines : "order_item_id"
  returns ||--o{ return_lines : "return_id"
  users ||--o{ returns : "paid_by"
  credit_bands
```

## Tables

| Table | Holds | Columns and types |
|---|---|---|
| `account_entries` | Opening balances, expenses, transfers, refunds, cash adjustments | id uuid, branch_id uuid, kind text, from_account text, to_account text, amount numeric, description text, user_id uuid, created_at timestamptz, voided_at timestamptz, void_reason text |
| `audit_logs` | Who did what, from where | id bigint, user_id uuid, action text, ip text, created_at timestamptz, target_id uuid |
| `branches` | Shop locations | id uuid, name text, is_active bool, created_at timestamptz |
| `cash_counts` | End-of-day till counts | id uuid, branch_id uuid, expected numeric, counted numeric, note text, status text, counted_by uuid, approved_by uuid, created_at timestamptz |
| `credit_bands` | Days for each debtor colour | id bool, yellow int, orange int, red int, dark_red int |
| `customers` | Buyers, price type and credit terms | id uuid, name text, phone text, address text, price_type text, credit_limit numeric, credit_days int, is_active bool, created_at timestamptz |
| `deliveries` | Distributor assignments and results | id uuid, order_id uuid, distributor_id uuid, status text, received_by text, empty_bottles int, empty_crates int, note text, assigned_by uuid, assigned_at timestamptz, completed_at timestamptz |
| `login_history` | Login and logout times | id bigint, user_id uuid, token_hash text, login_at timestamptz, logout_at timestamptz, last_active timestamptz |
| `order_items` | Lines with prices copied at sale | id bigint, order_id uuid, product_id uuid, description text, unit_bottles int, quantity int, unit_price numeric, unit_deposit numeric, bottle_deposit numeric |
| `orders` | Orders and invoices; opening debts | id uuid, invoice_no bigint, branch_id uuid, customer_id uuid, customer_name text, payment_type text, fulfilment text, delivery_address text, status text, goods_total numeric, deposit_total numeric, due_date date, created_by uuid, approved_by uuid, cancel_reason text, created_at timestamptz, released_at timestamptz, is_opening bool |
| `payments` | Money received and credit notes | id uuid, receipt_no bigint, order_id uuid, method text, amount numeric, payer_name text, account text, reference text, checkout_url text, status text, received_by uuid, approved_by uuid, created_at timestamptz, confirmed_at timestamptz |
| `product_units` | Single and pack/crate prices and deposits | id uuid, product_id uuid, kind text, name text, bottles int, retail_price numeric, wholesale_price numeric, deposit numeric |
| `products` | Drinks | id uuid, name text, size text, category text, reorder_level int, is_active bool |
| `purchase_items` | Lines and cost per unit | id bigint, purchase_id uuid, product_id uuid, unit_name text, unit_bottles int, quantity int, unit_cost numeric, expiry_date date |
| `purchases` | Goods bought from suppliers | id uuid, supplier_id uuid, branch_id uuid, invoice_ref text, purchase_date date, total numeric, payment_method text, payment_reference text, amount_paid numeric, due_date date, user_id uuid, created_at timestamptz |
| `return_lines` | Quantities and containers returned or lost | return_id uuid, order_item_id bigint, units int, bottles_back int, bottles_lost int, crates_back int, crates_lost int |
| `returns` | Empties and drink returns | id uuid, order_id uuid, kind text, status text, reason text, refund_to text, refund numeric, goods_value numeric, fee numeric, created_by uuid, approved_by uuid, created_at timestamptz, approved_at timestamptz, paid_by uuid, paid_at timestamptz |
| `sessions` | Active logins (token stored hashed) | token_hash text, user_id uuid, last_seen_at timestamptz, expires_at timestamptz |
| `stock_movements` | Every stock change; stock is their sum | id bigint, product_id uuid, branch_id uuid, quantity int, reason text, expiry_date date, note text, user_id uuid, created_at timestamptz |
| `suppliers` | Vendors | id uuid, name text, contact_person text, phone text, address text, is_active bool, created_at timestamptz |
| `users` | Staff and customer logins | id uuid, username text, full_name text, password_hash text, role text, branch_id uuid, is_active bool, must_change_password bool, failed_attempts int, locked_until timestamptz, created_at timestamptz, phone text, address text, employed_on date, customer_id uuid |

Views: `open_debts` (unpaid credit invoices with days overdue), `account_movements` (all money in and out).

Rules: financial records are voided or reversed, not deleted. Stock and balances are derived from movements. `pos_app` may delete only sessions and product units.
