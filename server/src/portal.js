import { Router } from 'express';
import { requireAuth, requireRole } from './auth.js';
import { pool } from './db.js';

export const portal = Router();
portal.use(requireAuth, requireRole('customer'));

// The customer comes from the session, never from the request, so nobody can ask for another's records.
portal.get('/', async (_req, res) => {
  const mine = '(SELECT customer_id FROM users WHERE id = $1)';
  const [orders, payments] = await Promise.all([
    pool.query(
      `SELECT CASE WHEN o.is_opening THEN 'Earlier debt' ELSE 'INV-' || lpad(o.invoice_no::text, 6, '0') END AS invoice,
         o.created_at AS at, o.status, o.due_date::text AS due, o.goods_total + o.deposit_total AS total,
         CASE WHEN o.payment_type = 'credit' THEN o.goods_total + o.deposit_total -
           coalesce((SELECT sum(amount) FROM payments p WHERE p.order_id = o.id AND p.status = 'confirmed'), 0)
           ELSE 0 END AS owed,
         (SELECT string_agg(quantity || ' x ' || description, ', ') FROM order_items WHERE order_id = o.id) AS items
       FROM orders o WHERE o.customer_id = ${mine} AND o.status <> 'cancelled' ORDER BY o.invoice_no DESC`,
      [res.locals.user.id],
    ),
    pool.query(
      `SELECT 'RCT-' || lpad(p.receipt_no::text, 6, '0') AS receipt, p.confirmed_at AS at, p.amount, p.method
       FROM payments p JOIN orders o ON o.id = p.order_id
       WHERE o.customer_id = ${mine} AND p.status = 'confirmed' ORDER BY p.receipt_no DESC`,
      [res.locals.user.id],
    ),
  ]);
  res.json({ orders: orders.rows, payments: payments.rows });
});
