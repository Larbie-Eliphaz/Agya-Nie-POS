import { Router } from 'express';
import argon2 from 'argon2';
import { z } from 'zod';
import { audit, requireAuth, requireRole, roles } from './auth.js';
import { pool } from './db.js';

// Who may manage whom. Enforced here, not only on screen.
const manageable = (actor) =>
  actor === 'super_admin' ? [...roles] : ['accounts', 'sales', 'distributor', 'customer'];

const profile = z.object({
  fullName: z.string().trim().min(1).max(100),
  role: z.enum(roles),
  phone: z.string().trim().max(20).default(''),
  address: z.string().trim().max(200).default(''),
  employedOn: z.iso.date().or(z.literal('')).default(''),
});
const password = z.string().min(10).max(128);

export const users = Router();
users.use(requireAuth, requireRole('admin'));

users.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, username, full_name AS "fullName", role, coalesce(phone,'') AS phone,
       coalesce(address,'') AS address, coalesce(employed_on::text,'') AS "employedOn",
       is_active AS active, coalesce(locked_until > now(), false) AS locked
     FROM users WHERE role = ANY($1) AND (strpos(lower(full_name), $2) > 0 OR strpos(username, $2) > 0)
     ORDER BY full_name LIMIT 100`,
    [manageable(res.locals.user.role), String(req.query.q ?? '').toLowerCase()],
  );
  res.json({ users: rows, roles: manageable(res.locals.user.role), me: res.locals.user.id });
});

users.post('/', async (req, res) => {
  const body = profile
    .extend({
      username: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9._]{3,30}$/),
      password,
    })
    .safeParse(req.body);
  if (!body.success)
    return void res.status(400).json({ error: 'Check the username, name and password (10+).' });
  const u = body.data;
  if (!manageable(res.locals.user.role).includes(u.role))
    return void res.status(403).json({ error: 'You cannot create that role.' });
  const { rows } = await pool.query(
    `INSERT INTO users (username, full_name, role, phone, address, employed_on, password_hash, branch_id)
     VALUES ($1,$2,$3,$4,$5,nullif($6,'')::date,$7,(SELECT branch_id FROM users WHERE id = $8))
     ON CONFLICT (username) DO NOTHING RETURNING id`,
    [
      u.username,
      u.fullName,
      u.role,
      u.phone,
      u.address,
      u.employedOn,
      await argon2.hash(u.password),
      res.locals.user.id,
    ],
  );
  if (!rows[0]) return void res.status(409).json({ error: 'That username is taken.' });
  await audit(req, res.locals.user.id, 'user_created', rows[0].id);
  res.status(201).json(rows[0]);
});

// Every route with :id first checks that the actor may manage that person.
users.param('id', async (_req, res, next, id) => {
  const { rows } = z.uuid().safeParse(id).success
    ? await pool.query('SELECT role FROM users WHERE id = $1', [id])
    : { rows: [] };
  if (!rows[0] || !manageable(res.locals.user.role).includes(rows[0].role))
    return void res.status(403).json({ error: 'You cannot manage this user.' });
  res.locals.targetRole = rows[0].role;
  next();
});

const endSessions = (id) => pool.query('DELETE FROM sessions WHERE user_id = $1', [id]);

users.post('/:id/profile', async (req, res) => {
  const body = profile.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'Check the details and try again.' });
  const u = body.data;
  const { id } = req.params;
  const roleChanged = u.role !== res.locals.targetRole;
  if (roleChanged && (id === res.locals.user.id || !manageable(res.locals.user.role).includes(u.role)))
    return void res.status(403).json({ error: 'You cannot make that role change.' });
  await pool.query(
    `UPDATE users SET full_name=$1, role=$2, phone=$3, address=$4, employed_on=nullif($5,'')::date WHERE id=$6`,
    [u.fullName, u.role, u.phone, u.address, u.employedOn, id],
  );
  if (roleChanged) await endSessions(id);
  await audit(req, res.locals.user.id, roleChanged ? 'role_changed' : 'user_updated', id);
  res.json({ ok: true });
});

users.post('/:id/:action', async (req, res, next) => {
  const { id, action } = req.params;
  if (!['reset-password', 'deactivate', 'activate', 'unlock'].includes(action)) return next();
  if (id === res.locals.user.id)
    return void res.status(403).json({ error: 'You cannot do this to your own account.' });
  if (action === 'reset-password') {
    const body = password.safeParse(req.body.password);
    if (!body.success) return void res.status(400).json({ error: 'Use 10 or more characters.' });
    await pool.query(
      'UPDATE users SET password_hash=$1, must_change_password=true, failed_attempts=0, locked_until=NULL WHERE id=$2',
      [await argon2.hash(body.data), id],
    );
  } else if (action === 'unlock') {
    await pool.query('UPDATE users SET failed_attempts=0, locked_until=NULL WHERE id=$1', [id]);
  } else {
    await pool.query('UPDATE users SET is_active=$1 WHERE id=$2', [action === 'activate', id]);
  }
  if (action === 'reset-password' || action === 'deactivate') await endSessions(id);
  await audit(req, res.locals.user.id, action, id);
  res.json({ ok: true });
});

users.get('/:id/activity', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT l.id, l.action, l.created_at AS at, a.full_name AS by, t.full_name AS target
     FROM audit_logs l LEFT JOIN users a ON a.id = l.user_id LEFT JOIN users t ON t.id = l.target_id
     WHERE l.user_id = $1 OR l.target_id = $1 ORDER BY l.id DESC LIMIT 50`,
    [req.params.id],
  );
  res.json(rows);
});
