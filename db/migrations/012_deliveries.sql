-- Up Migration
CREATE TABLE deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  distributor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned','delivered','failed')),
  received_by text NOT NULL DEFAULT '',
  empty_bottles int NOT NULL DEFAULT 0 CHECK (empty_bottles >= 0),
  empty_crates int NOT NULL DEFAULT 0 CHECK (empty_crates >= 0),
  note text NOT NULL DEFAULT '',
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
-- An order has at most one delivery that is in progress or done. Failed ones stay as history.
CREATE UNIQUE INDEX one_live_delivery ON deliveries (order_id) WHERE status <> 'failed';
GRANT SELECT, INSERT, UPDATE ON deliveries TO pos_app;

-- Down Migration
DROP TABLE deliveries;
