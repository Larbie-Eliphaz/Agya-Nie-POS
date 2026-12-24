-- Up Migration
-- Profit is counted when goods leave the shop.
ALTER TABLE orders ADD COLUMN released_at timestamptz;
UPDATE orders o SET released_at = coalesce((SELECT min(created_at) FROM stock_movements m
  WHERE m.reason = 'sold' AND m.note = 'Invoice ' || o.invoice_no), o.created_at)
WHERE status IN ('released','delivered');

-- Down Migration
ALTER TABLE orders DROP COLUMN released_at;
