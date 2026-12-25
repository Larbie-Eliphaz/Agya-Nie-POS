import { Router } from 'express';
import { z } from 'zod';
import { audit, requireAuth, requireRole } from './auth.js';
import { pool } from './db.js';

const money = z.coerce.number().min(0).max(1_000_000).multipleOf(0.01);
const unit = z.object({
  name: z.string().trim().min(1).max(30),
  bottles: z.coerce.number().int().min(1).max(1000),
  retail: money,
  wholesale: money,
  deposit: money,
});
const product = z.object({
  name: z.string().trim().min(1).max(80),
  size: z.string().trim().max(20),
  category: z.string().trim().min(1).max(40),
  reorderLevel: z.coerce.number().int().min(0),
  single: unit,
  bulk: unit.extend({ name: z.enum(['Pack', 'Crate']) }).nullable(),
});

export const products = Router();
products.use(requireAuth);

const branchOf = '(SELECT branch_id FROM users WHERE id = $1)';

products.get('/', requireRole('admin', 'accounts', 'sales'), async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT p.id, p.name, p.size, p.category, p.reorder_level AS "reorderLevel",
       coalesce((SELECT sum(quantity) FROM stock_movements m
                 WHERE m.product_id = p.id AND m.branch_id = ${branchOf}), 0)::int AS stock,
       (coalesce((SELECT sum(quantity) FROM stock_movements m
                  WHERE m.product_id = p.id AND m.branch_id = ${branchOf}), 0)
        - coalesce((SELECT sum(i.quantity * i.unit_bottles) FROM order_items i JOIN orders o ON o.id = i.order_id
                    WHERE i.product_id = p.id AND o.branch_id = ${branchOf}
                      AND o.status NOT IN ('released','delivered','cancelled')), 0))::int AS available,
       (SELECT json_object_agg(kind, json_build_object('name', name, 'bottles', bottles,
          'retail', retail_price, 'wholesale', wholesale_price, 'deposit', deposit))
        FROM product_units u WHERE u.product_id = p.id) AS units
     FROM products p WHERE p.is_active ORDER BY p.name, p.size`,
    [res.locals.user.id],
  );
  res.json(rows);
});

// Runs several queries so that all succeed or none do.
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

async function save(req, res) {
  const body = product.safeParse(req.body);
  const { id } = req.params;
  if (!body.success || (id && !z.uuid().safeParse(id).success))
    return void res.status(400).json({ error: 'Check the product details and prices.' });
  const p = body.data;
  const values = [p.name, p.size, p.category, p.reorderLevel];
  try {
    const saved = await transaction(async (db) => {
      const { rows } = await db.query(
        id
          ? 'UPDATE products SET name=$1, size=$2, category=$3, reorder_level=$4 WHERE id=$5 RETURNING id'
          : 'INSERT INTO products (name, size, category, reorder_level) VALUES ($1,$2,$3,$4) RETURNING id',
        id ? [...values, id] : values,
      );
      if (!rows[0]) return null;
      for (const [kind, u] of [
        ['single', { ...p.single, bottles: 1 }],
        ['bulk', p.bulk],
      ]) {
        if (!u) {
          await db.query('DELETE FROM product_units WHERE product_id = $1 AND kind = $2', [rows[0].id, kind]);
          continue;
        }
        await db.query(
          `INSERT INTO product_units (product_id, kind, name, bottles, retail_price, wholesale_price, deposit)
           VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (product_id, kind) DO UPDATE SET name=excluded.name,
           bottles=excluded.bottles, retail_price=excluded.retail_price,
           wholesale_price=excluded.wholesale_price, deposit=excluded.deposit`,
          [rows[0].id, kind, u.name, u.bottles, u.retail, u.wholesale, u.deposit],
        );
      }
      return rows[0];
    });
    if (!saved) return void res.status(404).json({ error: 'Product not found.' });
    await audit(req, res.locals.user.id, `${id ? 'product_updated' : 'product_created'}:${saved.id}`);
    res.json(saved);
  } catch (err) {
    if (err.code !== '23505') throw err;
    res.status(409).json({ error: 'A product with that name and size already exists.' });
  }
}
products.post('/', requireRole('admin'), save);
products.post('/:id', requireRole('admin'), save);

products.post('/:id/stock', requireRole('admin'), async (req, res) => {
  const body = z
    .object({
      reason: z.enum(['received', 'returned', 'damaged', 'expired', 'count']),
      quantity: z.number().int().min(0).max(1_000_000),
      expiryDate: z.iso.date().or(z.literal('')).default(''),
      note: z.string().trim().max(200).default(''),
    })
    .safeParse(req.body);
  if (!body.success || !z.uuid().safeParse(req.params.id).success)
    return void res.status(400).json({ error: 'Check the quantity and reason.' });
  const { reason, quantity, expiryDate, note } = body.data;
  const error = await transaction(async (db) => {
    // Lock the product so two people cannot change its stock at the same moment.
    const found = await db.query('SELECT 1 FROM products WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!found.rowCount) return 'Product not found.';
    const { rows } = await db.query(
      `SELECT coalesce(sum(quantity),0)::int AS stock FROM stock_movements
       WHERE product_id = $2 AND branch_id = ${branchOf}`,
      [res.locals.user.id, req.params.id],
    );
    const { stock } = rows[0];
    let change = quantity;
    if (reason === 'damaged' || reason === 'expired') change = -quantity;
    if (reason === 'count') change = quantity - stock;
    if (stock + change < 0) return `Only ${stock} bottles are in stock.`;
    await db.query(
      `INSERT INTO stock_movements (user_id, product_id, branch_id, quantity, reason, expiry_date, note)
       VALUES ($1,$2,${branchOf},$3,$4,nullif($5,'')::date,$6)`,
      [res.locals.user.id, req.params.id, change, reason, expiryDate, note],
    );
  });
  if (error) return void res.status(400).json({ error });
  res.json({ ok: true });
});

products.get('/:id/history', requireRole('admin', 'accounts'), async (req, res) => {
  if (!z.uuid().safeParse(req.params.id).success) return void res.json([]);
  const { rows } = await pool.query(
    `SELECT m.id, m.quantity, m.reason, m.note, m.expiry_date::text AS expiry, m.created_at AS at,
       u.full_name AS by
     FROM stock_movements m LEFT JOIN users u ON u.id = m.user_id
     WHERE m.product_id = $2 AND m.branch_id = ${branchOf} ORDER BY m.id DESC LIMIT 50`,
    [res.locals.user.id, req.params.id],
  );
  res.json(rows);
});
