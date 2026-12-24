-- Up Migration
CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text NOT NULL UNIQUE,
  address text NOT NULL DEFAULT '',
  price_type text NOT NULL DEFAULT 'retail' CHECK (price_type IN ('retail','wholesale')),
  credit_limit numeric(12,2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  credit_days int NOT NULL DEFAULT 0 CHECK (credit_days IN (0,7,14,21,28)),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  contact_person text NOT NULL DEFAULT '',
  phone text NOT NULL,
  address text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON customers, suppliers TO pos_app;

-- Down Migration
DROP TABLE customers, suppliers;
