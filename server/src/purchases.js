import { Router } from 'express';
import { z } from 'zod';
import { audit, requireAuth, requireRole } from './auth.js';
import { pool } from './db.js';

const purchase = z.object({
  supplierId: z.uuid(),
  date: z.iso.date(),
  invoiceRef: z.string().trim().max(50).default(''),
  method: z.enum(['cash', 'mobile_money', 'bank', 'cheque']),
  reference: z.string().trim().max(80).default(''),
  items: z
    .array(
      z.object({
        productId: z.uuid(),
        kind: z.enum(['single', 'bulk']),
        quantity: z.coerce.number().int().min(1).max(100_000),
        unitCost: z.coerce.number().min(0).max(1_000_000).multipleOf(0.01),
        expiryDate: z.iso.date().or(z.literal('')).default(''),
      }),
    )
    .min(1)
    .max(100),
});

export const purchases = Router();
purchases.use(requireAuth, requireRole('admin', 'accounts'));

purchases.get('/', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT p.id, p.purchase_date::text AS date, p.invoice_ref AS "invoiceRef", p.total,
       p.payment_method AS method, s.name AS supplier, u.full_name AS by,
       (SELECT json_agg(concat(i.quantity, ' x ', i.unit_name, ' ', pr.name, ' ', pr.size) ORDER BY i.id)
        FROM purchase_items i JOIN products pr ON pr.id = i.product_id WHERE i.purchase_id = p.id) AS items
     FROM purchases p JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.user_id
     WHERE p.branch_id = (SELECT branch_id FROM users WHERE id = $1)
     ORDER BY p.created_at DESC LIMIT 100`,
    [res.locals.user.id],
  );
  res.json(rows);
});

// The purchase, its items and the stock increase are saved together or not at all.
purchases.post('/', async (req, res) => {
  const body = purchase.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'Check the supplier, date and items.' });
  const p = body.data;
  if (p.method !== 'cash' && !p.reference)
    return void res.status(400).json({ error: 'Enter the transaction or cheque number.' });
  const userId = res.locals.user.id;
  const db = await pool.connect();
  const reject = async (error) => {
    await db.query('ROLLBACK');
    res.status(400).json({ error });
  };
  try {
    await db.query('BEGIN');
    const { rows } = await db.query(
      `INSERT INTO purchases (supplier_id, branch_id, invoice_ref, purchase_date, payment_method,
         payment_reference, user_id)
       SELECT s.id, u.branch_id, $2, $3, $4, $5, u.id FROM suppliers s, users u
       WHERE s.id = $1 AND s.is_active AND u.id = $6 RETURNING id`,
      [p.supplierId, p.invoiceRef, p.date, p.method, p.reference, userId],
    );
    if (!rows[0]) return void (await reject('Choose an active supplier.'));
    const { id } = rows[0];
    for (const item of p.items) {
      // Bottles per unit come from the database, never from the browser.
      const added = await db.query(
        `INSERT INTO purchase_items (purchase_id, product_id, unit_name, unit_bottles, quantity, unit_cost, expiry_date)
         SELECT $1, product_id, name, bottles, $4, $5, nullif($6,'')::date FROM product_units
         WHERE product_id = $2 AND kind = $3 RETURNING unit_bottles`,
        [id, item.productId, item.kind, item.quantity, item.unitCost, item.expiryDate],
      );
      if (!added.rows[0]) return void (await reject('One product or unit no longer exists.'));
      await db.query(
        `INSERT INTO stock_movements (product_id, branch_id, quantity, reason, expiry_date, note, user_id)
         SELECT $1, branch_id, $2, 'received', nullif($3,'')::date, $4, id FROM users WHERE id = $5`,
        [
          item.productId,
          item.quantity * added.rows[0].unit_bottles,
          item.expiryDate,
          `Purchase ${p.invoiceRef}`,
          userId,
        ],
      );
    }
    await db.query(
      `UPDATE purchases SET total = t.sum, amount_paid = t.sum
       FROM (SELECT sum(quantity * unit_cost) AS sum FROM purchase_items WHERE purchase_id = $1) t WHERE id = $1`,
      [id],
    );
    await db.query('COMMIT');
    await audit(req, userId, `purchase_created:${id}`);
    res.status(201).json({ id });
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  } finally {
    db.release();
  }
});
