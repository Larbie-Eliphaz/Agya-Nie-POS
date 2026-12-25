import { Router } from 'express';
import argon2 from 'argon2';
import { z } from 'zod';
import { audit, requireAuth, requireRole } from './auth.js';
import { pool } from './db.js';

const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ]{9,16}$/)
  .transform((v) => v.replaceAll(' ', ''));
const text = z.string().trim().max(200).default('');
const name = z.string().trim().min(1).max(100);
const active = z.boolean().default(true);

// Keys of each schema are column names. Only these fixed names reach the SQL.
const contact = z.object({ name, phone, address: text, is_active: active });
const credit = z.object({
  price_type: z.enum(['retail', 'wholesale']),
  credit_limit: z.coerce.number().min(0).max(10_000_000).multipleOf(0.01),
  credit_days: z.coerce.number().pipe(z.union([0, 7, 14, 21, 28].map((d) => z.literal(d)))),
});
const supplier = z.object({ name, contact_person: text, phone, address: text, is_active: active });

function records(table, { read, write, schemaFor }) {
  const router = Router();
  router.use(requireAuth);

  router.get('/', requireRole(...read), async (_req, res) => {
    const { rows } = await pool.query(`SELECT * FROM ${table} ORDER BY name`);
    res.json(rows);
  });

  const save = async (req, res) => {
    const { id } = req.params;
    const body = schemaFor(res.locals.user.role).safeParse(req.body);
    if (!body.success || (id && !z.uuid().safeParse(id).success))
      return void res.status(400).json({ error: 'Check the name, phone number and other details.' });
    const columns = Object.keys(body.data);
    const values = Object.values(body.data);
    const marks = columns.map((_c, i) => `$${i + 1}`);
    try {
      const { rows } = await pool.query(
        id
          ? `UPDATE ${table} SET ${columns.map((c, i) => `${c} = ${marks[i]}`)}
             WHERE id = $${values.length + 1} RETURNING id`
          : `INSERT INTO ${table} (${columns}) VALUES (${marks}) RETURNING id`,
        id ? [...values, id] : values,
      );
      if (!rows[0]) return void res.status(404).json({ error: 'Record not found.' });
      await audit(req, res.locals.user.id, `${table}_${id ? 'updated' : 'created'}:${rows[0].id}`);
      res.json(rows[0]);
    } catch (err) {
      if (err.code !== '23505') throw err;
      res.status(409).json({ error: 'That name or phone number is already recorded.' });
    }
  };
  router.post('/', requireRole(...write), save);
  router.post('/:id', requireRole(...write), save);
  return router;
}

export const customers = records('customers', {
  read: ['admin', 'accounts', 'sales'],
  write: ['admin', 'accounts', 'sales'],
  // Only admins decide price type and credit; other roles' values are dropped.
  schemaFor: (role) =>
    ['admin', 'super_admin'].includes(role)
      ? contact.extend(credit.shape)
      : contact.omit({ is_active: true }),
});
export const suppliers = records('suppliers', {
  read: ['admin', 'accounts'],
  write: ['admin', 'accounts'],
  schemaFor: () => supplier,
});

customers.post('/:id/login', requireRole('admin'), async (req, res) => {
  const body = z
    .object({
      username: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9._]{3,30}$/),
      password: z.string().min(10).max(128),
    })
    .safeParse(req.body);
  if (!body.success || !z.uuid().safeParse(req.params.id).success)
    return void res.status(400).json({ error: 'Enter a username and a password of 10 or more characters.' });
  const { rows } = await pool.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id, customer_id)
     SELECT $2, c.name, 'customer', $3, u.branch_id, c.id FROM customers c, users u WHERE c.id = $4 AND u.id = $1
     ON CONFLICT DO NOTHING RETURNING id`,
    [res.locals.user.id, body.data.username, await argon2.hash(body.data.password), req.params.id],
  );
  if (!rows[0])
    return void res.status(409).json({ error: 'The username is taken, or this customer has a login.' });
  await audit(req, res.locals.user.id, 'user_created', rows[0].id);
  res.status(201).json(rows[0]);
});
