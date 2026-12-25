-- Up Migration
-- Deposit of one bottle at the time of sale; the rest of a unit's deposit is the crate.
ALTER TABLE order_items ADD COLUMN bottle_deposit numeric(12,2) NOT NULL DEFAULT 0;
UPDATE order_items i SET bottle_deposit = least(u.deposit, trunc(i.unit_deposit / i.unit_bottles, 2))
FROM product_units u WHERE u.product_id = i.product_id AND u.kind = 'single';

CREATE TABLE returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  kind text NOT NULL CHECK (kind IN ('empties','goods')),
  status text NOT NULL CHECK (status IN ('pending','approved','rejected')),
  reason text NOT NULL DEFAULT '' CHECK (reason IN ('','expired','wrong_product')),
  refund_to text NOT NULL CHECK (refund_to IN ('cash','debt')),
  refund numeric(12,2) NOT NULL,          -- value given back
  goods_value numeric(12,2) NOT NULL DEFAULT 0,
  fee numeric(12,2) NOT NULL DEFAULT 0,   -- deposit kept for lost or damaged containers
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz
);
CREATE TABLE return_lines (
  return_id uuid NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
  order_item_id bigint NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  units int NOT NULL DEFAULT 0 CHECK (units >= 0),
  bottles_back int NOT NULL DEFAULT 0 CHECK (bottles_back >= 0),
  bottles_lost int NOT NULL DEFAULT 0 CHECK (bottles_lost >= 0),
  crates_back int NOT NULL DEFAULT 0 CHECK (crates_back >= 0),
  crates_lost int NOT NULL DEFAULT 0 CHECK (crates_lost >= 0)
);
GRANT SELECT, INSERT, UPDATE ON returns, return_lines TO pos_app;
ALTER TABLE payments DROP CONSTRAINT payments_method_check;
ALTER TABLE payments ADD CONSTRAINT payments_method_check
  CHECK (method IN ('cash','paystack','mobile_money','bank','cheque','credit_note'));
ALTER TABLE account_entries DROP CONSTRAINT account_entries_kind_check;
ALTER TABLE account_entries ADD CONSTRAINT account_entries_kind_check
  CHECK (kind IN ('opening','expense','transfer','adjustment','refund'));

-- Down Migration (development only: fails once returns have been recorded)
DROP TABLE return_lines, returns;
ALTER TABLE order_items DROP COLUMN bottle_deposit;
