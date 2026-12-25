import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';

// Development database only: creates a temporary user and removes it afterwards.
const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const username = `test_${Date.now()}`;
const password = 'temporary-pass-1';
const call = (path, body, cookie = '') =>
  fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'pos', cookie },
    body: body && JSON.stringify(body),
  });
const cookieOf = (res) => res.headers.get('set-cookie').split(';')[0];

after(async () => {
  await owner.query('DELETE FROM users WHERE username = $1', [username]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('login, forced password change, role limits, history, logout and lockout', async () => {
  await owner.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id)
     VALUES ($1,'Test','sales',$2,(SELECT id FROM branches LIMIT 1))`,
    [username, await argon2.hash(password)],
  );
  const message = async (body) => (await (await call('/auth/login', body)).json()).error;
  // The same words for an unknown username and for a wrong password.
  assert.equal(
    await message({ username: `${username}x`, password }),
    await message({ username, password: 'wrong' }),
  );
  assert.equal((await call('/dashboard/sales')).status, 401);
  let cookie = cookieOf(await call('/auth/login', { username, password }));
  assert.equal((await call('/dashboard/sales', undefined, cookie)).status, 403);
  cookie = cookieOf(await call('/auth/password', { current: password, next: 'a-new-password-2' }, cookie));
  assert.equal((await call('/dashboard/sales', undefined, cookie)).status, 200);
  assert.equal((await call('/dashboard/accounts', undefined, cookie)).status, 403);
  const history = await (await call('/auth/history', undefined, cookie)).json();
  assert.equal(history[0].current, true);
  assert.ok(history[1].logoutAt); // the session replaced by the password change
  await call('/auth/logout', {}, cookie);
  assert.equal((await call('/auth/me', undefined, cookie)).status, 401);
  const ended = await owner.query(
    'SELECT count(logout_at)::int AS n FROM login_history h JOIN users u ON u.id = h.user_id WHERE u.username = $1',
    [username],
  );
  assert.equal(ended.rows[0].n, 2);
  for (let i = 0; i < 5; i++) await call('/auth/login', { username, password: 'wrong' });
  assert.equal((await call('/auth/login', { username, password: 'a-new-password-2' })).status, 401);
});
