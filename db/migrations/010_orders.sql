-- Up Migration
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  customer_id uuid REFERENCES customers(id),
  customer_name text NOT NULL,
  payment_type text NOT NULL CHECK (payment_type IN ('cash','credit')),
  fulfilment text NOT NULL CHECK (fulfilment IN ('pickup','delivery')),
  delivery_address text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN
    ('pending_payment','awaiting_approval','credit_approved','paid','released','delivered','cancelled')),
  goods_total numeric(12,2) NOT NULL DEFAULT 0,
  deposit_total numeric(12,2) NOT NULL DEFAULT 0,
  due_date date,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Prices are copied here, so later price changes never alter an old invoice.
CREATE TABLE order_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id),
  description text NOT NULL,
  unit_bottles int NOT NULL CHECK (unit_bottles > 0),
  quantity int NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL,
  unit_deposit numeric(12,2) NOT NULL
);
GRANT SELECT, INSERT, UPDATE ON orders, order_items TO pos_app;
REVOKE UPDATE ON order_items FROM pos_app;

-- Down Migration
DROP TABLE order_items, orders;
