-- Up Migration
-- A debt from before this system: owed like any invoice, but not a new sale.
ALTER TABLE orders ADD COLUMN is_opening boolean NOT NULL DEFAULT false;
-- Links a customer's login to their record.
ALTER TABLE users ADD COLUMN customer_id uuid UNIQUE REFERENCES customers(id);

-- Down Migration
ALTER TABLE users DROP COLUMN customer_id;
ALTER TABLE orders DROP COLUMN is_opening;
