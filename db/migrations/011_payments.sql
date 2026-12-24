-- Up Migration
CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  order_id uuid NOT NULL REFERENCES orders(id),
  method text NOT NULL CHECK (method IN ('cash','paystack','mobile_money','bank','cheque')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  payer_name text NOT NULL,
  account text NOT NULL,           -- where the money went
  reference text UNIQUE,
  checkout_url text,
  status text NOT NULL CHECK (status IN ('pending','awaiting_approval','confirmed','failed')),
  received_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz
);
GRANT SELECT, INSERT, UPDATE ON payments TO pos_app;
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_reason_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_reason_check
  CHECK (reason IN ('received','returned','damaged','expired','count','sold'));

-- Down Migration (development only: fails once goods have been released)
DROP TABLE payments;
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_reason_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_reason_check
  CHECK (reason IN ('received','returned','damaged','expired','count'));
