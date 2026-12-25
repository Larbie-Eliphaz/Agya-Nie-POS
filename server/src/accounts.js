import { Router } from 'express';
import { z } from 'zod';
import { audit, requireAuth, requireRole } from './auth.js';
import { pool } from './db.js';

const names = ['Cash till', 'Mobile money', 'Paystack', 'Bank'];
const account = z.enum(names).or(z.literal('')).default('');
const money = z.coerce.number().min(0).max(10_000_000).multipleOf(0.01);
const isId = (id) => z.uuid().safeParse(id).success;
const isAdmin = (user) => ['admin', 'super_admin'].includes(user.role);
const branch = '(SELECT branch_id FROM users WHERE id = $1)';

export const accounts = Router();
accounts.use(requireAuth, requireRole('admin', 'accounts'));

accounts.get('/', async (_req, res) => {
  const rows = async (sql) => (await pool.query(sql, [res.locals.user.id])).rows;
  const [balances, entries, counts] = await Promise.all([
    rows(
      `SELECT account, sum(amount) AS balance FROM account_movements WHERE branch_id = ${branch} GROUP BY account`,
    ),
    rows(`SELECT e.id, e.kind, e.from_account AS "from", e.to_account AS "to", e.amount, e.description,
            e.created_at AS at, e.voided_at IS NOT NULL AS voided, u.full_name AS by
          FROM account_entries e LEFT JOIN users u ON u.id = e.user_id
          WHERE e.branch_id = ${branch} ORDER BY e.created_at DESC LIMIT 100`),
    rows(`SELECT c.id, c.expected, c.counted, c.counted - c.expected AS difference, c.note, c.status,
            c.created_at AS at, u.full_name AS by
          FROM cash_counts c LEFT JOIN users u ON u.id = c.counted_by
          WHERE c.branch_id = ${branch} ORDER BY c.created_at DESC LIMIT 30`),
  ]);
  const found = Object.fromEntries(balances.map((b) => [b.account, b.balance]));
  res.json({ balances: names.map((n) => [n, found[n] ?? '0.00']), entries, counts });
});

accounts.post('/entries', async (req, res) => {
  const body = z
    .object({
      kind: z.enum(['opening', 'expense', 'transfer']),
      from: account,
      to: account,
      amount: money.positive(),
      description: z.string().trim().min(3).max(200),
    })
    .safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'Enter an amount and a description.' });
  const { kind, amount, description } = body.data;
  const from = kind === 'opening' ? null : body.data.from || null;
  const to = kind === 'expense' ? null : body.data.to || null;
  if ((kind !== 'opening' && !from) || (kind !== 'expense' && !to) || from === to)
    return void res.status(400).json({ error: 'Choose the correct accounts.' });
  const user = res.locals.user;
  if (kind === 'opening' && !isAdmin(user))
    return void res.status(403).json({ error: 'Only an admin sets opening balances.' });
  const { rows } = await pool.query(
    `INSERT INTO account_entries (user_id, branch_id, kind, from_account, to_account, amount, description)
     VALUES ($1, ${branch}, $2, $3, $4, $5, $6) RETURNING id`,
    [user.id, kind, from, to, amount, description],
  );
  await audit(req, user.id, `account_${kind}:${rows[0].id}`);
  res.status(201).json(rows[0]);
});

accounts.post('/entries/:id/void', requireRole('admin'), async (req, res) => {
  const reason = z.string().trim().min(3).max(200).safeParse(req.body.reason);
  if (!reason.success || !isId(req.params.id)) return void res.status(400).json({ error: 'Give a reason.' });
  await pool.query(
    `UPDATE account_entries SET voided_at = now(), void_reason = $3
     WHERE id = $2 AND voided_at IS NULL AND kind <> 'refund' AND branch_id = ${branch}`,
    [res.locals.user.id, req.params.id, reason.data],
  );
  await audit(req, res.locals.user.id, `account_voided:${req.params.id}`);
  res.json({ ok: true });
});

accounts.post('/counts', requireRole('accounts'), async (req, res) => {
  const body = z.object({ counted: money, note: z.string().trim().max(200).default('') }).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'Enter the cash counted.' });
  const { counted, note } = body.data;
  try {
    const { rows } = await pool.query(
      `INSERT INTO cash_counts (counted_by, branch_id, expected, counted, note)
       SELECT $1, ${branch}, t.expected, $2, $3 FROM
         (SELECT coalesce(sum(amount), 0) AS expected FROM account_movements
          WHERE account = 'Cash till' AND branch_id = ${branch}) t
       WHERE t.expected = $2::numeric OR length($3) >= 3 RETURNING id`,
      [res.locals.user.id, counted, note],
    );
    if (!rows[0])
      return void res.status(400).json({ error: 'The cash does not match. Explain the difference.' });
    await audit(req, res.locals.user.id, `cash_counted:${rows[0].id}`);
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code !== '23505') throw err;
    res.status(409).json({ error: 'A cash count is already waiting for approval.' });
  }
});

// Approval by a second person brings the till balance into line with the cash actually there.
accounts.post('/counts/:id/:decision', requireRole('admin'), async (req, res) => {
  const { id, decision } = req.params;
  if (!isId(id) || !['approve', 'reject'].includes(decision))
    return void res.status(404).json({ error: 'Count not found.' });
  const userId = res.locals.user.id;
  const { rows } = await pool.query(
    `WITH done AS (
       UPDATE cash_counts SET status = $3, approved_by = $1
       WHERE id = $2 AND status = 'pending' AND counted_by <> $1 AND branch_id = ${branch}
       RETURNING branch_id, counted - expected AS diff),
     fix AS (
       INSERT INTO account_entries (user_id, branch_id, kind, from_account, to_account, amount, description)
       SELECT $1, branch_id, 'adjustment', CASE WHEN diff < 0 THEN 'Cash till' END,
         CASE WHEN diff > 0 THEN 'Cash till' END, abs(diff), 'Cash count difference'
       FROM done WHERE $3 = 'approved' AND diff <> 0)
     SELECT 1 FROM done`,
    [userId, id, decision === 'approve' ? 'approved' : 'rejected'],
  );
  if (!rows[0]) return void res.status(403).json({ error: 'You cannot decide on this count.' });
  await audit(req, userId, `cash_count_${decision}:${id}`);
  res.json({ ok: true });
});
