import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { pool } from './db.js';

export const roles = ['super_admin', 'admin', 'accounts', 'sales', 'distributor', 'customer'];

const IDLE_MINUTES = 30;
const cookie = {
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
};
const sha = (value) => createHash('sha256').update(value).digest('hex');
const dummyHash = await argon2.hash(randomBytes(16).toString('hex'));
const token = (req) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie ?? '')?.[1];
export const audit = (req, userId, action, targetId = null) =>
  pool.query('INSERT INTO audit_logs (user_id, action, ip, target_id) VALUES ($1,$2,$3,$4)', [
    userId,
    action,
    req.ip,
    targetId,
  ]);

async function startSession(res, userId) {
  const value = randomBytes(32).toString('hex');
  await pool.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '12 hours')",
    [sha(value), userId],
  );
  res.cookie('sid', value, cookie);
}

export async function requireAuth(req, res, next) {
  const value = token(req);
  const { rows } = value
    ? await pool.query(
        `UPDATE sessions s SET last_seen_at = now() FROM users u
         WHERE s.token_hash = $1 AND u.id = s.user_id AND u.is_active AND s.expires_at > now()
           AND s.last_seen_at > now() - make_interval(mins => $2)
         RETURNING u.id, u.username, u.full_name AS "fullName", u.role,
           u.must_change_password AS "mustChangePassword"`,
        [sha(value), IDLE_MINUTES],
      )
    : { rows: [] };
  if (!rows[0]) return void res.status(401).json({ error: 'Please log in.' });
  res.locals.user = rows[0];
  next();
}

// The super admin passes every role check.
export const requireRole =
  (...allowed) =>
  (_req, res, next) => {
    const user = res.locals.user;
    if (user.mustChangePassword) return void res.status(403).json({ error: 'Change your password first.' });
    if (user.role !== 'super_admin' && !allowed.includes(user.role))
      return void res.status(403).json({ error: 'You do not have access.' });
    next();
  };

export const auth = Router();
const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, skipSuccessfulRequests: true });

auth.post('/login', limiter, async (req, res) => {
  const body = z.object({ username: z.string().max(30), password: z.string().max(128) }).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'Enter your username and password.' });
  const { rows } = await pool.query(
    `SELECT id, password_hash, is_active, coalesce(locked_until > now(), false) AS locked
     FROM users WHERE username = $1`,
    [body.data.username.trim().toLowerCase()],
  );
  const user = rows[0];
  const valid = await argon2.verify(user?.password_hash ?? dummyHash, body.data.password);
  if (!user || !user.is_active || user.locked || !valid) {
    if (user && !user.locked && !valid)
      await pool.query(
        `UPDATE users SET failed_attempts = CASE WHEN failed_attempts >= 4 THEN 0 ELSE failed_attempts + 1 END,
         locked_until = CASE WHEN failed_attempts >= 4 THEN now() + interval '15 minutes' END WHERE id = $1`,
        [user.id],
      );
    await audit(req, user?.id ?? null, 'login_failed');
    // Only someone who already knows the password learns that the account is switched off.
    if (user && valid && !user.locked && !user.is_active)
      return void res
        .status(403)
        .json({ error: 'This account is deactivated. Ask an admin to activate it.' });
    // One message for every other case, so strangers cannot find out which usernames exist.
    return void res.status(401).json({
      error: 'Wrong username or password. Check both and try again. After 5 wrong attempts, wait 15 minutes.',
    });
  }
  await pool.query('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = $1', [user.id]);
  await startSession(res, user.id);
  await audit(req, user.id, 'login');
  res.json({ ok: true });
});

auth.get('/me', requireAuth, (_req, res) => void res.json(res.locals.user));

auth.get('/history', requireAuth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT h.id::int, h.login_at AS "loginAt", h.logout_at AS "logoutAt",
       coalesce(s.last_seen_at, h.last_active) AS "lastActive", h.token_hash = $2 AS current,
       coalesce(s.expires_at > now() AND s.last_seen_at > now() - make_interval(mins => $3), false) AS active
     FROM login_history h LEFT JOIN sessions s ON s.token_hash = h.token_hash
     WHERE h.user_id = $1 ORDER BY h.id DESC LIMIT 6`,
    [res.locals.user.id, sha(token(req)), IDLE_MINUTES],
  );
  res.json(rows);
});

// Read-only details of the signed-in person. Changes are made by an admin under Users.
auth.get('/profile', requireAuth, async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT u.username, u.phone, u.address, u.employed_on::text AS "employedOn", b.name AS branch
     FROM users u JOIN branches b ON b.id = u.branch_id WHERE u.id = $1`,
    [res.locals.user.id],
  );
  res.json(rows[0]);
});

auth.post('/logout', requireAuth, async (req, res) => {
  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [sha(token(req))]);
  await audit(req, res.locals.user.id, 'logout');
  res.clearCookie('sid', cookie).json({ ok: true });
});

auth.post('/password', limiter, requireAuth, async (req, res) => {
  const body = z
    .object({ current: z.string().max(128), next: z.string().min(10).max(128) })
    .safeParse(req.body);
  if (!body.success || body.data.current === body.data.next)
    return void res.status(400).json({ error: 'Use a new password of at least 10 characters.' });
  const { id } = res.locals.user;
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [id]);
  if (!(await argon2.verify(rows[0].password_hash, body.data.current)))
    return void res.status(400).json({ error: 'Your current password is wrong.' });
  await pool.query('UPDATE users SET password_hash = $1, must_change_password = false WHERE id = $2', [
    await argon2.hash(body.data.next),
    id,
  ]);
  await pool.query('DELETE FROM sessions WHERE user_id = $1', [id]);
  await startSession(res, id);
  await audit(req, id, 'password_changed');
  res.json({ ok: true });
});
