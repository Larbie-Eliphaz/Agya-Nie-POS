import { Router } from 'express';
import { z } from 'zod';
import { audit, requireAuth, requireRole } from './auth.js';
import { pool } from './db.js';

export const bands = async (db = pool) => (await db.query('SELECT * FROM credit_bands')).rows[0];
export const flagFor = (days, b) =>
  days <= 0
    ? 'green'
    : days <= b.yellow
      ? 'yellow'
      : days <= b.orange
        ? 'orange'
        : days <= b.red
          ? 'red'
          : days <= b.dark_red
            ? 'dark_red'
            : 'black';

const branch = '(SELECT branch_id FROM users WHERE id = $1)';
export const debtors = Router();
debtors.use(requireAuth);

// Attendants see only the colour, so they can warn a customer at order entry.
debtors.get('/flags', requireRole('admin', 'accounts', 'sales'), async (_req, res) => {
  const b = await bands();
  const { rows } = await pool.query(
    `SELECT customer_id AS id, max(days)::int AS days FROM open_debts WHERE branch_id = ${branch} GROUP BY customer_id`,
    [res.locals.user.id],
  );
  res.json(Object.fromEntries(rows.map((r) => [r.id, { days: r.days, flag: flagFor(r.days, b) }])));
});

debtors.get('/', requireRole('admin', 'accounts'), async (_req, res) => {
  const b = await bands();
  const { rows } = await pool.query(
    `SELECT c.id, c.name, c.phone, sum(d.balance) AS balance, max(d.days)::int AS days,
       coalesce(sum(d.balance) FILTER (WHERE d.days > 0), 0) AS overdue,
       json_agg(json_build_object('invoice', 'INV-' || lpad(d.invoice_no::text, 6, '0'), 'due', d.due_date,
         'total', d.total, 'paid', d.paid, 'balance', d.balance, 'days', d.days) ORDER BY d.due_date) AS invoices
     FROM open_debts d JOIN customers c ON c.id = d.customer_id
     WHERE d.branch_id = ${branch} GROUP BY c.id ORDER BY max(d.days) DESC, sum(d.balance) DESC`,
    [res.locals.user.id],
  );
  res.json({ bands: b, debtors: rows.map((r) => ({ ...r, flag: flagFor(r.days, b) })) });
});

debtors.post('/bands', requireRole(), async (req, res) => {
  const day = z.coerce.number().int().min(1).max(3650);
  const body = z.object({ yellow: day, orange: day, red: day, dark_red: day }).safeParse(req.body);
  const b = body.data;
  if (!body.success || !(b.yellow < b.orange && b.orange < b.red && b.red < b.dark_red))
    return void res.status(400).json({ error: 'Each colour needs more days than the one before.' });
  await pool.query('UPDATE credit_bands SET yellow=$1, orange=$2, red=$3, dark_red=$4', [
    b.yellow,
    b.orange,
    b.red,
    b.dark_red,
  ]);
  await audit(req, res.locals.user.id, `credit_bands:${Object.values(b).join('/')}`);
  res.json({ ok: true });
});

const repayment = z.object({
  amount: z.coerce.number().positive().max(10_000_000).multipleOf(0.01),
  method: z.enum(['cash', 'mobile_money', 'bank', 'cheque']),
  payer: z.string().trim().min(1).max(100),
  reference: z
    .string()
    .trim()
    .max(80)
    .regex(/^[^/]*$/)
    .default(''),
});

// One sum of money, applied to the oldest invoices first.
debtors.post('/:id/repay', requireRole('accounts'), async (req, res) => {
  const body = repayment.safeParse(req.body);
  const manual = body.data?.method !== 'cash';
  if (!body.success || !z.uuid().safeParse(req.params.id).success || (manual && !body.data.reference))
    return void res.status(400).json({ error: 'Check the amount, payer and reference.' });
  const p = body.data;
  const userId = res.locals.user.id;
  const account = { cash: 'Cash till', mobile_money: 'Mobile money', bank: 'Bank', cheque: 'Bank' }[p.method];
  const db = await pool.connect();
  const refuse = async (error) => {
    await db.query('ROLLBACK');
    res.status(400).json({ error });
  };
  try {
    await db.query('BEGIN');
    await db.query('SELECT 1 FROM orders WHERE customer_id = $1 FOR UPDATE', [req.params.id]);
    if (manual) {
      const used = await db.query(
        `SELECT 1 FROM payments WHERE reference = $1 OR starts_with(reference, $1 || '/')`,
        [p.reference],
      );
      if (used.rowCount) return void (await refuse('That reference was already used.'));
    }
    // Money is counted in pesewas so that no fraction is lost.
    const { rows } = await db.query(
      `SELECT d.order_id, d.invoice_no, ((d.total - coalesce((SELECT sum(amount) FROM payments x
          WHERE x.order_id = d.order_id AND x.status <> 'failed'), 0)) * 100)::int AS room
       FROM open_debts d WHERE d.customer_id = $2 AND d.branch_id = ${branch}
       ORDER BY d.due_date, d.invoice_no`,
      [userId, req.params.id],
    );
    let left = Math.round(p.amount * 100);
    if (left > rows.reduce((sum, r) => sum + Math.max(r.room, 0), 0))
      return void (await refuse('The amount is more than this customer can still pay.'));
    for (const r of rows) {
      const part = Math.min(left, Math.max(r.room, 0));
      if (!part) continue;
      await db.query(
        `INSERT INTO payments (order_id, method, amount, payer_name, account, reference, status, received_by, confirmed_at)
         VALUES ($1,$2,$3::numeric / 100,$4,$5,$6,$7,$8, CASE WHEN $7 = 'confirmed' THEN now() END)`,
        [
          r.order_id,
          p.method,
          part,
          p.payer,
          account,
          manual ? `${p.reference}/${r.invoice_no}` : null,
          manual ? 'awaiting_approval' : 'confirmed',
          userId,
        ],
      );
      left -= part;
    }
    await db.query('COMMIT');
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  } finally {
    db.release();
  }
  await audit(req, userId, `debt_repayment:${req.params.id}:${p.amount}`);
  res.status(201).json({ ok: true });
});

// A debt carried over from before the system. Its due date sets its colour.
debtors.post('/opening', requireRole('admin'), async (req, res) => {
  const body = z
    .object({
      customerId: z.uuid(),
      amount: z.coerce.number().positive().max(10_000_000).multipleOf(0.01),
      due: z.iso.date(),
    })
    .safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'Choose a customer, amount and due date.' });
  const { customerId, amount, due } = body.data;
  const { rows } = await pool.query(
    `INSERT INTO orders (branch_id, customer_id, customer_name, payment_type, fulfilment, status, goods_total,
       due_date, is_opening, created_by)
     SELECT u.branch_id, c.id, c.name, 'credit', 'pickup', 'released', $3, $4, true, u.id
     FROM customers c, users u WHERE c.id = $2 AND u.id = $1 RETURNING id`,
    [res.locals.user.id, customerId, amount, due],
  );
  if (!rows[0]) return void res.status(404).json({ error: 'Customer not found.' });
  await audit(req, res.locals.user.id, `opening_debt:${rows[0].id}:${amount}`);
  res.status(201).json(rows[0]);
});
