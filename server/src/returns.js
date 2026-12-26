import { Router } from 'express';
import { z } from 'zod';
import { audit, requireAuth, requireRole } from './auth.js';
import { pool } from './db.js';

const DAYS = 3;
const count = z.coerce.number().int().min(0).max(100_000).default(0);
const input = z.object({
  orderId: z.uuid(),
  kind: z.enum(['empties', 'goods']),
  reason: z.enum(['', 'expired', 'wrong_product']).default(''),
  refundTo: z.enum(['cash', 'debt']),
  lines: z
    .array(
      z.object({
        itemId: z.coerce.number().int(),
        units: count,
        bottlesBack: count,
        bottlesLost: count,
        cratesBack: count,
        cratesLost: count,
      }),
    )
    .min(1)
    .max(100),
});
class Refused extends Error {}

// What is still out on each line of an order. Money is in pesewas.
const lineSql = `SELECT i.id::int, i.order_id, i.product_id, i.description, i.unit_bottles AS size, i.quantity,
    (i.unit_price * 100)::int AS price, (i.unit_deposit * 100)::int AS deposit, (i.bottle_deposit * 100)::int AS bottle,
    coalesce(sum(l.units), 0)::int AS returned,
    coalesce(sum(l.bottles_back + l.bottles_lost), 0)::int AS bottles_done,
    coalesce(sum(l.crates_back + l.crates_lost), 0)::int AS crates_done
  FROM order_items i
  LEFT JOIN (return_lines l JOIN returns r ON r.id = l.return_id AND r.status IN ('approved','paid')) ON l.order_item_id = i.id`;
const outstanding = (i) => {
  const crate = i.deposit - i.size * i.bottle;
  const units = i.quantity - i.returned;
  return {
    ...i,
    crate,
    bottles: i.bottle > 0 ? Math.max(units * i.size - i.bottles_done, 0) : 0,
    crates: i.size > 1 && crate > 0 ? Math.max(units - i.crates_done, 0) : 0,
  };
};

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

// Gives the value back: first off this invoice's unpaid balance, then other debts if chosen, the rest in cash.
async function payOut(db, ret, userId) {
  const { rows } = await db.query(
    `SELECT d.order_id, (d.balance * 100)::int AS owed FROM open_debts d JOIN orders o ON o.id = $1
     WHERE d.order_id = o.id OR ($2 AND d.customer_id = o.customer_id AND d.branch_id = o.branch_id)
     ORDER BY d.order_id <> o.id, d.due_date`,
    [ret.order_id, ret.refund_to === 'debt'],
  );
  let left = Math.round(Number(ret.refund) * 100);
  for (const debt of rows) {
    const part = Math.min(left, debt.owed);
    if (!part) continue;
    await db.query(
      `INSERT INTO payments (order_id, method, amount, payer_name, account, status, received_by, confirmed_at)
       VALUES ($1, 'credit_note', $2::numeric / 100, 'Return', 'Credit note', 'confirmed', $3, now())`,
      [debt.order_id, part, userId],
    );
    left -= part;
  }
  if (left)
    await db.query(
      `INSERT INTO account_entries (branch_id, kind, from_account, amount, description, user_id)
       SELECT branch_id, 'refund', 'Cash till', $2::numeric / 100, 'Refund for invoice ' || invoice_no, $3
       FROM orders WHERE id = $1`,
      [ret.order_id, left, userId],
    );
  return left / 100;
}

async function restock(db, ret, userId) {
  if (ret.reason !== 'wrong_product') return; // expired drinks are not sellable
  await db.query(
    `INSERT INTO stock_movements (product_id, branch_id, quantity, reason, note, user_id)
     SELECT i.product_id, o.branch_id, l.units * i.unit_bottles, 'returned', 'Return, invoice ' || o.invoice_no, $2
     FROM return_lines l JOIN order_items i ON i.id = l.order_item_id JOIN orders o ON o.id = i.order_id
     WHERE l.return_id = $1 AND l.units > 0`,
    [ret.id, userId],
  );
}

export const returnRoutes = Router();
returnRoutes.use(requireAuth, requireRole('sales', 'accounts', 'admin'));

returnRoutes.get('/', async (_req, res) => {
  const branch = '(SELECT branch_id FROM users WHERE id = $1)';
  const userId = res.locals.user.id;
  const { rows: items } = await pool.query(
    `${lineSql} JOIN orders o ON o.id = i.order_id
     WHERE o.branch_id = ${branch} AND o.status IN ('released','delivered') GROUP BY i.id`,
    [userId],
  );
  const { rows: orders } = await pool.query(
    `SELECT id, 'INV-' || lpad(invoice_no::text, 6, '0') AS invoice, customer_name AS customer,
       current_date - released_at::date <= ${DAYS} AS recent
     FROM orders WHERE branch_id = ${branch} AND status IN ('released','delivered') AND NOT is_opening
     ORDER BY invoice_no DESC`,
    [userId],
  );
  const { rows: list } = await pool.query(
    `SELECT r.id, r.kind, r.status, r.reason, r.refund, r.fee, r.created_at AS at, o.customer_name AS customer,
       'INV-' || lpad(o.invoice_no::text, 6, '0') AS invoice, u.full_name AS by
     FROM returns r JOIN orders o ON o.id = r.order_id LEFT JOIN users u ON u.id = r.created_by
     WHERE o.branch_id = ${branch} ORDER BY r.created_at DESC LIMIT 50`,
    [userId],
  );
  // Accounts only processes refunds, so it gets no list of orders to return against.
  const lines = res.locals.user.role === 'accounts' ? [] : items.map(outstanding);
  res.json({
    returns: list,
    orders: (res.locals.user.role === 'accounts' ? [] : orders)
      .map((o) => ({ ...o, items: lines.filter((i) => i.order_id === o.id) }))
      .filter((o) => o.recent || o.items.some((i) => i.bottles || i.crates)),
  });
});

returnRoutes.post('/', requireRole('sales'), async (req, res) => {
  const body = input.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'Check the quantities.' });
  const p = body.data;
  const goods = p.kind === 'goods';
  if (goods && !p.reason)
    return void res.status(400).json({ error: 'Returns are for expired or wrong products only.' });
  const userId = res.locals.user.id;
  try {
    const result = await transaction(async (db) => {
      const order = await db.query(
        `SELECT current_date - released_at::date AS age FROM orders
         WHERE id = $1 AND status IN ('released','delivered') AND NOT is_opening FOR UPDATE`,
        [p.orderId],
      );
      if (!order.rows[0]) throw new Refused('Goods from this invoice have not left the shop.');
      if (goods && order.rows[0].age > DAYS)
        throw new Refused(`Drinks can only be returned within ${DAYS} days.`);
      const pending = await db.query(`SELECT 1 FROM returns WHERE order_id = $1 AND status = 'pending'`, [
        p.orderId,
      ]);
      if (pending.rowCount) throw new Refused('A return for this invoice is waiting for approval.');
      const { rows } = await db.query(`${lineSql} WHERE i.order_id = $1 GROUP BY i.id`, [p.orderId]);

      let value = 0;
      let goodsValue = 0;
      let fee = 0;
      const seen = new Set();
      const lines = p.lines
        .map((l) => {
          const found = rows.find((r) => r.id === l.itemId);
          if (!found || seen.has(l.itemId)) throw new Refused('Check the items.');
          seen.add(l.itemId);
          const i = outstanding(found);
          if (goods) {
            // Containers already settled as empties cannot come back again as full drinks.
            const free =
              i.quantity - i.returned - Math.max(Math.ceil(i.bottles_done / i.size), i.crates_done);
            if (l.units > free) throw new Refused(`Only ${free} of ${i.description} can be returned.`);
            goodsValue += l.units * i.price;
            value += l.units * (i.price + i.deposit);
            return { ...l, bottlesBack: 0, bottlesLost: 0, cratesBack: 0, cratesLost: 0 };
          }
          if (l.bottlesBack + l.bottlesLost > i.bottles || l.cratesBack + l.cratesLost > i.crates)
            throw new Refused(`More empties than are still out for ${i.description}.`);
          value += l.bottlesBack * i.bottle + l.cratesBack * i.crate;
          fee += l.bottlesLost * i.bottle + l.cratesLost * i.crate;
          return { ...l, units: 0 };
        })
        .filter((l) => l.units + l.bottlesBack + l.bottlesLost + l.cratesBack + l.cratesLost > 0);
      if (!lines.length) throw new Refused('Enter at least one quantity.');

      const { rows: made } = await db.query(
        `INSERT INTO returns (order_id, kind, status, reason, refund_to, refund, goods_value, fee, created_by, approved_at)
         VALUES ($1,$2,$3,$4,$5,$6::numeric / 100,$7::numeric / 100,$8::numeric / 100,$9,
           CASE WHEN $3 = 'approved' THEN now() END) RETURNING *`,
        [p.orderId, p.kind, 'pending', goods ? p.reason : '', p.refundTo, value, goodsValue, fee, userId],
      );
      for (const l of lines)
        await db.query('INSERT INTO return_lines VALUES ($1,$2,$3,$4,$5,$6,$7)', [
          made[0].id,
          l.itemId,
          l.units,
          l.bottlesBack,
          l.bottlesLost,
          l.cratesBack,
          l.cratesLost,
        ]);
      return { id: made[0].id };
    });
    await audit(req, userId, `return_${p.kind}:${result.id}`);
    res.status(201).json(result);
  } catch (err) {
    if (!(err instanceof Refused)) throw err;
    res.status(400).json({ error: err.message });
  }
});

// Accounts hands the money back, once, after an admin has approved.
returnRoutes.post('/:id/pay', requireRole('accounts'), async (req, res) => {
  if (!z.uuid().safeParse(req.params.id).success)
    return void res.status(404).json({ error: 'Return not found.' });
  const userId = res.locals.user.id;
  const result = await transaction(async (db) => {
    const { rows } = await db.query(
      `UPDATE returns r SET status = 'paid', paid_by = $2, paid_at = now() FROM orders o
       WHERE r.id = $1 AND r.status = 'approved' AND o.id = r.order_id
         AND o.branch_id = (SELECT branch_id FROM users WHERE id = $2) RETURNING r.*`,
      [req.params.id, userId],
    );
    return rows[0] ? { cash: await payOut(db, rows[0], userId) } : null;
  });
  if (!result) return void res.status(409).json({ error: 'This refund is not waiting to be paid.' });
  await audit(req, userId, `return_paid:${req.params.id}`);
  res.json(result);
});

returnRoutes.post('/:id/:decision', requireRole('admin'), async (req, res) => {
  const { id, decision } = req.params;
  if (!z.uuid().safeParse(id).success || !['approve', 'reject'].includes(decision))
    return void res.status(404).json({ error: 'Return not found.' });
  const userId = res.locals.user.id;
  const result = await transaction(async (db) => {
    const { rows } = await db.query(
      `UPDATE returns SET status = $3, approved_by = $2, approved_at = now()
       WHERE id = $1 AND status = 'pending' AND created_by <> $2 RETURNING *`,
      [id, userId, decision === 'approve' ? 'approved' : 'rejected'],
    );
    if (!rows[0]) return null;
    if (decision === 'reject') return { ok: true };
    await restock(db, rows[0], userId);
    return { ok: true };
  });
  if (!result) return void res.status(403).json({ error: 'You cannot decide on this return.' });
  await audit(req, userId, `return_${decision}:${id}`);
  res.json(result);
});
