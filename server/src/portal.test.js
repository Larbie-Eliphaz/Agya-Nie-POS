import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const tag = `q${Date.now()}`;
const password = 'temporary-pass-1';
const headers = { 'content-type': 'application/json', 'x-requested-with': 'pos' };
const call = (path, body, cookie = '') =>
  fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...headers, cookie },
    body: body && JSON.stringify(body),
  });
const login = async (username) =>
  (await call('/auth/login', { username, password })).headers.get('set-cookie').split(';')[0];

after(async () => {
  await owner.query('DELETE FROM orders WHERE customer_name LIKE $1', [`${tag}%`]);
  await owner.query('DELETE FROM users WHERE username LIKE $1', [`${tag}%`]);
  await owner.query('DELETE FROM customers WHERE name LIKE $1', [`${tag}%`]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('an earlier debt shows only to its own customer', async () => {
  await owner.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id, must_change_password)
     VALUES ($1,'Test','admin',$2,(SELECT id FROM branches LIMIT 1),false)`,
    [`${tag}admin`, await argon2.hash(password)],
  );
  const admin = await login(`${tag}admin`);
  const views = [];
  for (const n of [1, 2]) {
    const { rows } = await owner.query('INSERT INTO customers (name, phone) VALUES ($1, $2) RETURNING id', [
      tag + n,
      String(Date.now() + n).slice(-10),
    ]);
    const username = `${tag}c${n}`;
    assert.equal((await call(`/customers/${rows[0].id}/login`, { username, password }, admin)).status, 201);
    if (n === 1) {
      const debt = { customerId: rows[0].id, amount: 75, due: '2026-12-01' };
      assert.equal((await call('/debtors/opening', debt, admin)).status, 201);
    }
    await owner.query('UPDATE users SET must_change_password = false WHERE username = $1', [username]);
    views.push(await (await call('/portal', undefined, await login(username))).json());
  }
  assert.equal(views[0].orders[0].owed, '75.00');
  assert.equal(views[1].orders.length, 0);
});
