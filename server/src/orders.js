import { Router } from 'express';
import { z } from 'zod';
import { audit, requireAuth, requireRole } from './auth.js';
import { pool } from './db.js';

const order = z.object({
  customerId: z.uuid().or(z.literal('')),
  paymentType: z.enum(['cash', 'credit']),
  fulfilment: z.enum(['pickup', 'delivery']),
  address: z.string().trim().max(200).default(''),
  items: z
    .array(
      z.object({
        productId: z.uuid(),
        kind: z.enum(['single', 'bulk']),
        quantity: z.coerce.number().int().min(1).max(100_000),
      }),
    )
    .min(1)
    .max(100),
});
const isAdmin = (user) => ['admin', 'super_admin'].includes(user.role);
class Refused extends Error {}

async function transaction(work) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  } finally {
    db.release();
  }
}

export const orders = Router();
orders.use(requireAuth, requireRole('admin', 'accounts', 'sales'));

// Sales people see only their own orders.
orders.get('/', async (_req, res) => {
  const user = res.locals.user;
  const { rows } = await pool.query(
    `SELECT o.id, 'INV-' || lpad(o.invoice_no::text, 6, '0') AS invoice, o.customer_name AS customer,
       o.payment_type AS "paymentType", o.fulfilment, o.delivery_address AS address, o.status,
       o.goods_total AS goods, o.deposit_total AS deposit, o.goods_total + o.deposit_total AS total,
       coalesce((SELECT sum(amount) FROM payments y WHERE y.order_id = o.id AND y.status = 'confirmed'), 0) AS paid, o.due_date::text AS due, o.created_at AS at, u.full_name AS by,
       (SELECT json_agg(json_build_object('description', description, 'quantity', quantity,
          'price', unit_price, 'deposit', unit_deposit) ORDER BY id)
        FROM order_items WHERE order_id = o.id) AS items
     FROM orders o LEFT JOIN users u ON u.id = o.created_by
     WHERE o.branch_id = (SELECT branch_id FROM users WHERE id = $1) AND ($2 OR o.created_by = $1)
     ORDER BY o.invoice_no DESC LIMIT 200`,
    [user.id, user.role !== 'sales'],
  );
  res.json(rows);
});

orders.post('/', async (req, res) => {
  const body = order.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'Add at least one product with a quantity.' });
  const o = body.data;
  const userId = res.locals.user.id;
  try {
    const id = await transaction(async (db) => {
      let customer = { name: 'Walk-in customer', price_type: 'retail' };
      if (o.customerId) {
        // The lock stops two orders using the same credit at once.
        const found = await db.query('SELECT * FROM customers WHERE id = $1 AND is_active FOR UPDATE', [
          o.customerId,
        ]);
        if (!found.rows[0]) throw new Refused('Choose an active customer.');
        customer = found.rows[0];
      }
      const credit = o.paymentType === 'credit';
      if (credit && !(customer.credit_days > 0 && Number(customer.credit_limit) > 0))
        throw new Refused('This customer is not allowed to buy on credit.');
      if (o.fulfilment === 'delivery' && (!o.customerId || !o.address))
        throw new Refused('A delivery needs a recorded customer and an address.');

      const ids = [...new Set(o.items.map((i) => i.productId))];
      await db.query('SELECT 1 FROM products WHERE id = ANY($1) ORDER BY id FOR UPDATE', [ids]);
      const { rows } = await db.query(
        `INSERT INTO orders (branch_id, customer_id, customer_name, payment_type, fulfilment, delivery_address,
           status, due_date, created_by)
         SELECT branch_id, $2, $3, $4, $5, $6, 'pending_payment', current_date + $7::int, id
         FROM users WHERE id = $1 RETURNING id`,
        [
          userId,
          o.customerId || null,
          customer.name,
          o.paymentType,
          o.fulfilment,
          o.address,
          credit ? customer.credit_days : null,
        ],
      );
      const orderId = rows[0].id;
      // $5 is one of two fixed column names, never text from the browser.
      const price = customer.price_type === 'wholesale' ? 'wholesale_price' : 'retail_price';
      for (const item of o.items) {
        const added = await db.query(
          `INSERT INTO order_items (order_id, product_id, description, unit_bottles, quantity, unit_price, unit_deposit)
           SELECT $1, p.id, concat(p.name, ' ', p.size, ' (', u.name, ')'), u.bottles, $4, u.${price}, u.deposit
           FROM products p JOIN product_units u ON u.product_id = p.id
           WHERE p.id = $2 AND u.kind = $3 AND p.is_active`,
          [orderId, item.productId, item.kind, item.quantity],
        );
        if (!added.rowCount) throw new Refused('One product or unit no longer exists.');
      }
      // Stock promised to unreleased orders cannot be sold twice.
      const short = await db.query(
        `SELECT p.name FROM products p WHERE p.id = ANY($1) AND
           coalesce((SELECT sum(quantity) FROM stock_movements m
             WHERE m.product_id = p.id AND m.branch_id = o.branch_id), 0)
           < (SELECT sum(i.quantity * i.unit_bottles) FROM order_items i JOIN orders x ON x.id = i.order_id
             WHERE i.product_id = p.id AND x.branch_id = o.branch_id
               AND x.status NOT IN ('released','delivered','cancelled'))`.replace(
          'FROM products p WHERE',
          'FROM products p, orders o WHERE o.id = $2 AND',
        ),
        [ids, orderId],
      );
      if (short.rows[0]) throw new Refused(`Not enough stock of ${short.rows[0].name}.`);
      await db.query(
        `UPDATE orders SET goods_total = t.goods, deposit_total = t.deposit
         FROM (SELECT sum(quantity * unit_price) AS goods, sum(quantity * unit_deposit) AS deposit
               FROM order_items WHERE order_id = $1) t WHERE id = $1`,
        [orderId],
      );
      if (credit) {
        const check = await db.query(
          `SELECT coalesce(sum(goods_total + deposit_total - coalesce((SELECT sum(amount) FROM payments y WHERE y.order_id = orders.id AND y.status = 'confirmed'), 0)), 0) > $2
             OR coalesce(bool_or(due_date < current_date AND goods_total + deposit_total > coalesce((SELECT sum(amount) FROM payments y WHERE y.order_id = orders.id AND y.status = 'confirmed'), 0)), false) AS blocked
           FROM orders WHERE customer_id = $1 AND payment_type = 'credit' AND status <> 'cancelled'`,
          [o.customerId, customer.credit_limit],
        );
        await db.query('UPDATE orders SET status = $2 WHERE id = $1', [
          orderId,
          check.rows[0].blocked ? 'awaiting_approval' : 'credit_approved',
        ]);
      }
      return orderId;
    });
    await audit(req, userId, `order_created:${id}`);
    res.status(201).json({ id });
  } catch (err) {
    if (!(err instanceof Refused)) throw err;
    res.status(400).json({ error: err.message });
  }
});

orders.post('/:id/approve', requireRole('admin'), async (req, res) => {
  if (!z.uuid().safeParse(req.params.id).success)
    return void res.status(404).json({ error: 'Order not found.' });
  const { rowCount } = await pool.query(
    `UPDATE orders SET status = 'credit_approved', approved_by = $2 WHERE id = $1 AND status = 'awaiting_approval'`,
    [req.params.id, res.locals.user.id],
  );
  if (!rowCount) return void res.status(409).json({ error: 'This order is not waiting for approval.' });
  await audit(req, res.locals.user.id, `order_approved:${req.params.id}`);
  res.json({ ok: true });
});

orders.post('/:id/cancel', async (req, res) => {
  const reason = z.string().trim().min(3).max(200).safeParse(req.body.reason);
  if (!reason.success || !z.uuid().safeParse(req.params.id).success)
    return void res.status(400).json({ error: 'Give a reason for cancelling.' });
  const user = res.locals.user;
  const { rowCount } = await pool.query(
    `UPDATE orders SET status = 'cancelled', cancel_reason = $2 WHERE id = $1
     AND status IN ('pending_payment','awaiting_approval','credit_approved') AND ($3 OR created_by = $4)
     AND NOT EXISTS (SELECT 1 FROM payments y WHERE y.order_id = orders.id AND y.status <> 'failed')`,
    [req.params.id, reason.data, isAdmin(user), user.id],
  );
  if (!rowCount) return void res.status(409).json({ error: 'You cannot cancel this order.' });
  await audit(req, user.id, `order_cancelled:${req.params.id}`);
  res.json({ ok: true });
});

// Handing goods over takes them out of stock, once, and only when paid or on approved credit.
orders.post('/:id/release', async (req, res) => {
  const userId = res.locals.user.id;
  const { rows } = z.uuid().safeParse(req.params.id).success
    ? await pool.query(
        `WITH released AS (
           UPDATE orders SET status = 'released' WHERE id = $1 AND status IN ('paid','credit_approved')
           RETURNING id, branch_id, invoice_no)
         INSERT INTO stock_movements (product_id, branch_id, quantity, reason, note, user_id)
         SELECT i.product_id, r.branch_id, -(i.quantity * i.unit_bottles), 'sold', 'Invoice ' || r.invoice_no, $2
         FROM released r JOIN order_items i ON i.order_id = r.id RETURNING id`,
        [req.params.id, userId],
      )
    : { rows: [] };
  if (!rows[0]) return void res.status(409).json({ error: 'This order cannot be released.' });
  await audit(req, userId, `order_released:${req.params.id}`);
  res.json({ ok: true });
});
