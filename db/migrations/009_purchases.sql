-- Up Migration
CREATE TABLE purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  invoice_ref text NOT NULL DEFAULT '',
  purchase_date date NOT NULL,
  total numeric(12,2) NOT NULL DEFAULT 0,
  payment_method text NOT NULL CHECK (payment_method IN ('cash','mobile_money','bank','cheque')),
  payment_reference text NOT NULL DEFAULT '',
  -- Room for supplier credit later. For now every purchase is paid in full.
  amount_paid numeric(12,2) NOT NULL DEFAULT 0,
  due_date date,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE purchase_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purchase_id uuid NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id),
  unit_name text NOT NULL,
  unit_bottles int NOT NULL CHECK (unit_bottles > 0),
  quantity int NOT NULL CHECK (quantity > 0),
  unit_cost numeric(12,2) NOT NULL CHECK (unit_cost >= 0),
  expiry_date date
);
GRANT SELECT, INSERT, UPDATE ON purchases, purchase_items TO pos_app;
REVOKE UPDATE ON purchase_items FROM pos_app;

-- Down Migration
DROP TABLE purchase_items, purchases;
