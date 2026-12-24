import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const tag = `c${Date.now()}`;
const password = 'temporary-pass-1';
const call = (path, body, cookie = '') =>
  fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'pos', cookie },
    body: body && JSON.stringify(body),
  });

after(async () => {
  await owner.query('DELETE FROM customers WHERE name = $1', [tag]);
  await owner.query('DELETE FROM users WHERE username = $1', [tag]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('a sales person cannot give credit or see suppliers', async () => {
  await owner.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id, must_change_password)
     VALUES ($1,'Test','sales',$2,(SELECT id FROM branches LIMIT 1),false)`,
    [tag, await argon2.hash(password)],
  );
  const login = await call('/auth/login', { username: tag, password });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const person = { name: tag, phone: String(Date.now()).slice(-10), credit_limit: 5000, credit_days: 28 };
  assert.equal((await call('/customers', person, cookie)).status, 200);
  const list = await (await call('/customers', undefined, cookie)).json();
  assert.equal(Number(list.find((c) => c.name === tag).credit_limit), 0);
  assert.equal((await call('/suppliers', undefined, cookie)).status, 403);
});
