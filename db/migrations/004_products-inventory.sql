-- Up Migration
CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  size text NOT NULL DEFAULT '',
  category text NOT NULL,
  reorder_level int NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (name, size)
);
-- "single" is one bottle or can; "bulk" is a pack or crate.
CREATE TABLE product_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('single','bulk')),
  name text NOT NULL,
  bottles int NOT NULL CHECK (bottles > 0),
  retail_price numeric(12,2) NOT NULL CHECK (retail_price >= 0),
  wholesale_price numeric(12,2) NOT NULL CHECK (wholesale_price >= 0),
  deposit numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  UNIQUE (product_id, kind)
);
-- Stock is the sum of movements, so every quantity has a history.
CREATE TABLE stock_movements (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  quantity int NOT NULL,
  reason text NOT NULL CHECK (reason IN ('received','returned','damaged','expired','count')),
  expiry_date date,
  note text NOT NULL DEFAULT '',
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON stock_movements (product_id, branch_id);
REVOKE UPDATE ON stock_movements FROM pos_app;

-- Down Migration
DROP TABLE stock_movements, product_units, products;
