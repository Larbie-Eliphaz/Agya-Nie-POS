-- Up Migration
-- Upper limit (days overdue) of each colour. Anything above dark_red is black.
CREATE TABLE credit_bands (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  yellow int NOT NULL, orange int NOT NULL, red int NOT NULL, dark_red int NOT NULL,
  CHECK (0 < yellow AND yellow < orange AND orange < red AND red < dark_red)
);
INSERT INTO credit_bands (yellow, orange, red, dark_red) VALUES (7, 14, 21, 28);

-- One row per unpaid credit invoice.
CREATE VIEW open_debts AS
SELECT o.id AS order_id, o.customer_id, o.branch_id, o.invoice_no, o.due_date,
       o.goods_total + o.deposit_total AS total,
       coalesce(p.paid, 0) AS paid,
       o.goods_total + o.deposit_total - coalesce(p.paid, 0) AS balance,
       greatest(current_date - o.due_date, 0) AS days
FROM orders o
LEFT JOIN (SELECT order_id, sum(amount) AS paid FROM payments WHERE status = 'confirmed' GROUP BY order_id) p
  ON p.order_id = o.id
WHERE o.payment_type = 'credit' AND o.status <> 'cancelled'
  AND o.goods_total + o.deposit_total > coalesce(p.paid, 0);

GRANT SELECT, UPDATE ON credit_bands TO pos_app;
GRANT SELECT ON open_debts TO pos_app;

-- Down Migration
DROP VIEW open_debts;
DROP TABLE credit_bands;
