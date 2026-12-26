import { Router } from 'express';
import { requireAuth, requireRole } from './auth.js';
import { pool } from './db.js';

export const summary = Router();
summary.use(requireAuth, requireRole('admin', 'accounts', 'sales', 'distributor'));

const invoice = `'INV-' || lpad(o.invoice_no::text, 6, '0')`;

// Each role receives only the figures it is allowed to see.
summary.get('/', async (_req, res) => {
  const { id, role } = res.locals.user;
  const rows = async (sql, values = [id]) => (await pool.query(sql, values)).rows;
  const branch = '(SELECT branch_id FROM users WHERE id = $1)';

  if (role === 'distributor') {
    const [counts] = await rows(
      `SELECT count(*) FILTER (WHERE status = 'assigned')::int AS pending,
         count(*) FILTER (WHERE status = 'delivered')::int AS delivered
       FROM deliveries WHERE distributor_id = $1`,
    );
    return void res.json({
      tiles: [
        ['Pending deliveries', counts.pending],
        ['Completed deliveries', counts.delivered],
      ],
    });
  }

  const money = role !== 'sales';
  const mine = money ? `o.branch_id = ${branch}` : 'o.created_by = $1';
  const paid = `coalesce((SELECT sum(amount) FROM payments p WHERE p.order_id = o.id AND p.status = 'confirmed'), 0)`;
  const [totals] = await rows(
    `SELECT coalesce(sum(goods_total) FILTER (WHERE created_at::date = current_date AND NOT is_opening), 0) AS sales,
       count(*) FILTER (WHERE created_at::date = current_date AND NOT is_opening)::int AS orders,
       coalesce(sum(goods_total + deposit_total - ${paid}) FILTER (WHERE payment_type = 'credit'), 0) AS owed,
       count(*) FILTER (WHERE due_date < current_date AND goods_total + deposit_total > ${paid})::int AS overdue
     FROM orders o WHERE ${mine} AND status <> 'cancelled'`,
  );
  const [stock] = await rows(
    `SELECT count(*)::int AS low FROM products p WHERE p.is_active AND p.reorder_level >=
       coalesce((SELECT sum(quantity) FROM stock_movements m WHERE m.product_id = p.id AND m.branch_id = ${branch}), 0)`,
  );
  const recent = await rows(
    `SELECT ${invoice} AS invoice, customer_name AS name, goods_total + deposit_total AS amount, status
     FROM orders o WHERE ${mine} ORDER BY invoice_no DESC LIMIT 5`,
  );
  const tiles = [
    ['Sales today', totals.sales, 'money'],
    ['Orders today', totals.orders],
    ['Low or out of stock', stock.low],
  ];
  if (role === 'accounts') tiles.pop(); // stock is not an accounts matter
  if (!money) return void res.json({ tiles, recent });

  const chart = await rows(
    `SELECT to_char(d, 'DD Mon') AS day,
       coalesce((SELECT sum(goods_total + deposit_total) FROM orders
         WHERE branch_id = ${branch} AND status <> 'cancelled' AND NOT is_opening AND created_at::date = d::date), 0)::float AS sales,
       coalesce((SELECT sum(p.amount) FROM payments p JOIN orders o ON o.id = p.order_id
         WHERE o.branch_id = ${branch} AND p.status = 'confirmed' AND p.method <> 'credit_note' AND p.confirmed_at::date = d::date), 0)::float AS received
     FROM generate_series(current_date - 6, current_date, interval '1 day') d ORDER BY d`,
  );
  const payments = await rows(
    `SELECT ${invoice} AS invoice, p.payer_name AS name, p.amount, p.status
     FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.branch_id = ${branch}
     ORDER BY p.receipt_no DESC LIMIT 5`,
  );
  tiles.push(
    ['Received today', chart[6].received, 'money'],
    ['Amount owed', totals.owed, 'money'],
    ['Overdue invoices', totals.overdue],
  );
  res.json({ tiles, recent, chart, payments });
});
