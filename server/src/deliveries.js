import { Router } from 'express';
import { z } from 'zod';
import { audit, requireAuth, requireRole } from './auth.js';
import { pool } from './db.js';

const isId = (id) => z.uuid().safeParse(id).success;
const isAdmin = (user) => ['admin', 'super_admin'].includes(user.role);

export const deliveries = Router();
deliveries.use(requireAuth, requireRole('admin', 'distributor'));

// Distributors see only their own deliveries.
deliveries.get('/', async (_req, res) => {
  const user = res.locals.user;
  const { rows } = await pool.query(
    `SELECT d.id, d.status, d.received_by AS "receivedBy", d.empty_bottles AS bottles, d.empty_crates AS crates,
       d.note, d.assigned_at AS at, u.full_name AS distributor, o.status AS "orderStatus",
       'INV-' || lpad(o.invoice_no::text, 6, '0') AS invoice, o.customer_name AS customer, c.phone,
       o.delivery_address AS address,
       (SELECT json_agg(concat(quantity, ' x ', description) ORDER BY id) FROM order_items WHERE order_id = o.id) AS items
     FROM deliveries d JOIN orders o ON o.id = d.order_id
       LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN users u ON u.id = d.distributor_id
     WHERE o.branch_id = (SELECT branch_id FROM users WHERE id = $1) AND ($2 OR d.distributor_id = $1)
     ORDER BY d.assigned_at DESC LIMIT 100`,
    [user.id, isAdmin(user)],
  );
  res.json(rows);
});

// What still needs a distributor, and who can take it.
deliveries.get('/unassigned', requireRole('admin'), async (_req, res) => {
  const branch = '(SELECT branch_id FROM users WHERE id = $1)';
  const [orders, people] = await Promise.all([
    pool.query(
      `SELECT id, 'INV-' || lpad(invoice_no::text, 6, '0') AS invoice, customer_name AS customer,
         delivery_address AS address FROM orders o
       WHERE fulfilment = 'delivery' AND status IN ('paid','credit_approved','released') AND branch_id = ${branch}
         AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.order_id = o.id AND d.status <> 'failed')
       ORDER BY invoice_no`,
      [res.locals.user.id],
    ),
    pool.query(
      `SELECT id, full_name AS name FROM users
       WHERE role = 'distributor' AND is_active AND branch_id = ${branch} ORDER BY full_name`,
      [res.locals.user.id],
    ),
  ]);
  res.json({ orders: orders.rows, distributors: people.rows });
});

deliveries.post('/', requireRole('admin'), async (req, res) => {
  const body = z.object({ orderId: z.uuid(), distributorId: z.uuid() }).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'Choose a distributor.' });
  const { rows } = await pool.query(
    `INSERT INTO deliveries (order_id, distributor_id, assigned_by)
     SELECT o.id, u.id, $3 FROM orders o JOIN users u ON u.branch_id = o.branch_id
     WHERE o.id = $1 AND u.id = $2 AND u.role = 'distributor' AND u.is_active
       AND o.fulfilment = 'delivery' AND o.status IN ('paid','credit_approved','released')
     ON CONFLICT DO NOTHING RETURNING id`,
    [body.data.orderId, body.data.distributorId, res.locals.user.id],
  );
  if (!rows[0]) return void res.status(409).json({ error: 'This order cannot be assigned.' });
  await audit(req, res.locals.user.id, `delivery_assigned:${rows[0].id}`, body.data.distributorId);
  res.status(201).json(rows[0]);
});

const result = z.object({
  delivered: z.boolean(),
  receivedBy: z.string().trim().max(100).default(''),
  bottles: z.coerce.number().int().min(0).max(100_000).default(0),
  crates: z.coerce.number().int().min(0).max(10_000).default(0),
  note: z.string().trim().max(200).default(''),
});

deliveries.post('/:id/complete', async (req, res) => {
  const body = result.safeParse(req.body);
  const r = body.data;
  if (!body.success || !isId(req.params.id) || (r.delivered ? !r.receivedBy : !r.note))
    return void res.status(400).json({ error: 'Enter who received the goods, or why delivery failed.' });
  const user = res.locals.user;
  // A delivery can succeed only after the goods were released from the shop.
  const { rows } = await pool.query(
    `WITH done AS (
       UPDATE deliveries d SET status = $2, received_by = $3, empty_bottles = $4, empty_crates = $5,
         note = $6, completed_at = now()
       FROM orders o WHERE d.id = $1 AND o.id = d.order_id AND d.status = 'assigned'
         AND ($2 = 'failed' OR o.status = 'released') AND ($7 OR d.distributor_id = $8)
       RETURNING d.order_id),
     updated AS (UPDATE orders SET status = 'delivered' WHERE $2 = 'delivered' AND id IN (SELECT order_id FROM done))
     SELECT order_id FROM done`,
    [
      req.params.id,
      r.delivered ? 'delivered' : 'failed',
      r.receivedBy,
      r.bottles,
      r.crates,
      r.note,
      isAdmin(user),
      user.id,
    ],
  );
  if (!rows[0])
    return void res
      .status(409)
      .json({ error: 'Not saved. Check that the goods were released and it is yours.' });
  await audit(req, user.id, `delivery_${r.delivered ? 'done' : 'failed'}:${req.params.id}`);
  res.json({ ok: true });
});
