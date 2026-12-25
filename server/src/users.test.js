import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const stamp = Date.now();
const password = 'temporary-pass-1';
const call = (path, body, cookie = '') =>
  fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'pos', cookie },
    body: body && JSON.stringify(body),
  });

after(async () => {
  await owner.query('DELETE FROM users WHERE username LIKE $1', [`t${stamp}%`]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('an admin manages staff but not admins', async () => {
  const { rows } = await owner.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id, must_change_password)
     VALUES ($1,'Test admin','admin',$2,(SELECT id FROM branches LIMIT 1),false) RETURNING id`,
    [`t${stamp}a`, await argon2.hash(password)],
  );
  const login = await call('/auth/login', { username: `t${stamp}a`, password });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const person = { username: `t${stamp}s`, fullName: 'Test sales', role: 'sales', password };
  assert.equal((await call('/users', { ...person, role: 'admin' }, cookie)).status, 403);
  const created = await call('/users', person, cookie);
  assert.equal(created.status, 201);
  const { id } = await created.json();
  assert.equal((await call(`/users/${rows[0].id}/deactivate`, {}, cookie)).status, 403);
  assert.equal((await call(`/users/${id}/deactivate`, {}, cookie)).status, 200);
  assert.equal((await call('/auth/login', { username: person.username, password })).status, 403); // deactivated
});

test('only admins reach backups', async () => {
  const { backups } = await import('./backup-routes.js');
  const guard = backups.stack[1].handle;
  const status = (role) => {
    let code = 200;
    const res = { locals: { user: { role } }, status: (c) => ((code = c), { json: () => {} }) };
    guard({}, res, () => {});
    return code;
  };
  assert.equal(status('admin'), 200);
  assert.equal(status('accounts'), 403);
});
