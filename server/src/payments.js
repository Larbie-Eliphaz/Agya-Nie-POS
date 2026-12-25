import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { audit, requireAuth, requireRole } from './auth.js';
import { pool } from './db.js';

const isId = (id) => z.uuid().safeParse(id).success;

async function paystack(path, body) {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new Error('PAYSTACK_SECRET_KEY is not set');
  const res = await fetch(`https://api.paystack.co${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = await res.json();
  if (!res.ok || !json.status) throw new Error(json.message ?? 'Paystack error');
  return json.data;
}

// An order becomes "paid" only when confirmed money covers it.
const settle = (db, orderId) =>
  db.query(
    `UPDATE orders SET status = 'paid' WHERE id = $1 AND status = 'pending_payment'
     AND goods_total + deposit_total <=
       (SELECT coalesce(sum(amount), 0) FROM payments WHERE order_id = $1 AND status = 'confirmed')`,
    [orderId],
  );

async function confirm(id, approver = null) {
  const { rows } = await pool.query(
    `UPDATE payments SET status = 'confirmed', confirmed_at = now(), approved_by = $2
     WHERE id = $1 AND status <> 'confirmed' RETURNING order_id`,
    [id, approver],
  );
  if (rows[0]) await settle(pool, rows[0].order_id);
}

// Ask Paystack directly. Nothing from the browser or a customer's phone is trusted.
export async function checkPayment(id) {
  const { rows } = await pool.query(
    `SELECT reference, (amount * 100)::int AS pesewas, status FROM payments WHERE id = $1 AND method = 'paystack'`,
    [id],
  );
  const payment = rows[0];
  if (!payment || payment.status === 'confirmed') return payment?.status ?? 'not_found';
  const data = await paystack(`/transaction/verify/${payment.reference}`);
  if (data.status !== 'success' || data.amount !== payment.pesewas || data.currency !== 'GHS')
    return payment.status;
  await confirm(id);
  return 'confirmed';
}

export async function checkPending() {
  const { rows } = await pool.query(
    `SELECT id FROM payments WHERE method = 'paystack' AND status = 'pending' AND created_at > now() - interval '1 day'`,
  );
  for (const { id } of rows) await checkPayment(id).catch(() => {});
}

export const payments = Router();
payments.use(requireAuth, requireRole('accounts', 'admin'));

payments.get('/', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT p.id, 'RCT-' || lpad(p.receipt_no::text, 6, '0') AS receipt,
       'INV-' || lpad(o.invoice_no::text, 6, '0') AS invoice, p.method, p.amount, p.payer_name AS payer,
       p.account, p.reference, p.status, o.fulfilment,
       (SELECT json_agg(concat(quantity, ' x ', description) ORDER BY id) FROM order_items WHERE order_id = o.id) AS items, p.checkout_url AS url, p.created_at AS at, u.full_name AS by,
       o.goods_total + o.deposit_total - coalesce((SELECT sum(amount) FROM payments x
         WHERE x.order_id = o.id AND x.status = 'confirmed'), 0) AS balance
     FROM payments p JOIN orders o ON o.id = p.order_id LEFT JOIN users u ON u.id = p.received_by
     WHERE o.branch_id = (SELECT branch_id FROM users WHERE id = $1) ORDER BY p.receipt_no DESC LIMIT 100`,
    [res.locals.user.id],
  );
  res.json(rows);
});

const payment = z.object({
  orderId: z.uuid(),
  method: z.enum(['cash', 'paystack', 'mobile_money', 'bank', 'cheque']),
  amount: z.coerce.number().positive().max(10_000_000).multipleOf(0.01),
  payer: z.string().trim().min(1).max(100),
  reference: z.string().trim().max(80).default(''),
});

// Only accounts receives money.
payments.post('/', requireRole('accounts'), async (req, res) => {
  const body = payment.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'Check the amount and payer name.' });
  const p = body.data;
  const manual = !['cash', 'paystack'].includes(p.method);
  if (manual && !p.reference) return void res.status(400).json({ error: 'Enter the transaction reference.' });
  const reference = p.method === 'paystack' ? `AN-${randomUUID()}` : manual ? p.reference : null;
  const account = {
    cash: 'Cash till',
    paystack: 'Paystack',
    mobile_money: 'Mobile money',
    bank: 'Bank',
    cheque: 'Bank',
  };
  const userId = res.locals.user.id;

  const db = await pool.connect();
  let id;
  try {
    await db.query('BEGIN');
    // Locking the order stops the same balance being paid twice at once.
    const order = await db.query(
      `SELECT goods_total + deposit_total AS total FROM orders WHERE id = $1
       AND status NOT IN ('cancelled','awaiting_approval') FOR UPDATE`,
      [p.orderId],
    );
    const room = order.rows[0]
      ? await db.query(
          `SELECT $2::numeric - coalesce(sum(amount), 0) >= $3::numeric AS ok FROM payments
           WHERE order_id = $1 AND status <> 'failed'`,
          [p.orderId, order.rows[0].total, p.amount],
        )
      : null;
    if (!room?.rows[0].ok) {
      await db.query('ROLLBACK');
      return void res
        .status(400)
        .json({ error: 'The amount is more than is owed, or the order is not payable.' });
    }
    const { rows } = await db.query(
      `INSERT INTO payments (order_id, method, amount, payer_name, account, reference, status, received_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [
        p.orderId,
        p.method,
        p.amount,
        p.payer,
        account[p.method],
        reference,
        manual ? 'awaiting_approval' : 'pending',
        userId,
      ],
    );
    id = rows[0].id;
    await db.query('COMMIT');
  } catch (err) {
    await db.query('ROLLBACK');
    if (err.code === '23505') return void res.status(409).json({ error: 'That reference was already used.' });
    throw err;
  } finally {
    db.release();
  }
  await audit(req, userId, `payment_recorded:${id}`);

  if (p.method === 'cash') await confirm(id);
  if (p.method !== 'paystack') return void res.status(201).json({ id });
  try {
    const data = await paystack('/transaction/initialize', {
      email: process.env.PAYSTACK_EMAIL,
      amount: Math.round(p.amount * 100),
      currency: 'GHS',
      reference,
    });
    await pool.query('UPDATE payments SET checkout_url = $2 WHERE id = $1', [id, data.authorization_url]);
    res.status(201).json({ id, url: data.authorization_url });
  } catch (err) {
    console.error('Paystack:', err.message);
    await pool.query(`UPDATE payments SET status = 'failed' WHERE id = $1`, [id]);
    res.status(502).json({ error: 'Could not reach Paystack. Check the internet and the settings.' });
  }
});

payments.post('/:id/check', requireRole('accounts'), async (req, res) => {
  if (!isId(req.params.id)) return void res.status(404).json({ error: 'Payment not found.' });
  try {
    res.json({ status: await checkPayment(req.params.id) });
  } catch (err) {
    console.error('Paystack:', err.message);
    res.status(502).json({ error: 'Could not check with Paystack yet.' });
  }
});

// Frees the balance for another method. A later successful check still confirms it.
payments.post('/:id/cancel', requireRole('accounts'), async (req, res) => {
  if (isId(req.params.id))
    await pool.query(
      `UPDATE payments SET status = 'failed' WHERE id = $1 AND status IN ('pending','awaiting_approval')`,
      [req.params.id],
    );
  await audit(req, res.locals.user.id, `payment_cancelled:${req.params.id}`);
  res.json({ ok: true });
});

// Manual entries need an admin who did not record them.
payments.post('/:id/approve', requireRole('admin'), async (req, res) => {
  const { rows } = isId(req.params.id)
    ? await pool.query(
        `SELECT 1 FROM payments WHERE id = $1 AND status = 'awaiting_approval' AND received_by <> $2`,
        [req.params.id, res.locals.user.id],
      )
    : { rows: [] };
  if (!rows[0]) return void res.status(403).json({ error: 'You cannot approve this payment.' });
  await confirm(req.params.id, res.locals.user.id);
  await audit(req, res.locals.user.id, `payment_approved:${req.params.id}`);
  res.json({ ok: true });
});
