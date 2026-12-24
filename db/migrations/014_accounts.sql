-- Up Migration
-- Money entries that are not sales or purchases. Voided, never deleted.
CREATE TABLE account_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  kind text NOT NULL CHECK (kind IN ('opening','expense','transfer','adjustment')),
  from_account text CHECK (from_account IN ('Cash till','Mobile money','Paystack','Bank')),
  to_account text CHECK (to_account IN ('Cash till','Mobile money','Paystack','Bank')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  description text NOT NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  void_reason text,
  CHECK (from_account IS NOT NULL OR to_account IS NOT NULL),
  CHECK (from_account IS DISTINCT FROM to_account)
);
CREATE TABLE cash_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  expected numeric(12,2) NOT NULL,
  counted numeric(12,2) NOT NULL CHECK (counted >= 0),
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  counted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_pending_count ON cash_counts (branch_id) WHERE status = 'pending';

-- Every movement of money in one place. Balances are always calculated, never typed in.
CREATE VIEW account_movements AS
SELECT o.branch_id, p.account, p.amount FROM payments p JOIN orders o ON o.id = p.order_id
  WHERE p.status = 'confirmed'
UNION ALL
SELECT branch_id, CASE payment_method WHEN 'cash' THEN 'Cash till' WHEN 'mobile_money' THEN 'Mobile money'
  ELSE 'Bank' END, -amount_paid FROM purchases
UNION ALL
SELECT branch_id, to_account, amount FROM account_entries WHERE to_account IS NOT NULL AND voided_at IS NULL
UNION ALL
SELECT branch_id, from_account, -amount FROM account_entries WHERE from_account IS NOT NULL AND voided_at IS NULL;

GRANT SELECT, INSERT, UPDATE ON account_entries, cash_counts TO pos_app;
GRANT SELECT ON account_movements TO pos_app;

-- Down Migration
DROP VIEW account_movements;
DROP TABLE cash_counts, account_entries;
