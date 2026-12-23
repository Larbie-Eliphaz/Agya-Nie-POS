import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const tag = `p${Date.now()}`;
const password = 'temporary-pass-1';
const call = (path, body, cookie = '') =>
  fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'pos', cookie },
    body: body && JSON.stringify(body),
  });
async function loginAs(role) {
  await owner.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id, must_change_password)
     VALUES ($1,'Test',$2,$3,(SELECT id FROM branches LIMIT 1),false)`,
    [`${tag}${role}`, role, await argon2.hash(password)],
  );
  const res = await call('/auth/login', { username: `${tag}${role}`, password });
  return res.headers.get('set-cookie').split(';')[0];
}

after(async () => {
  const mine = '(SELECT id FROM products WHERE name = $1)';
  await owner.query(`DELETE FROM stock_movements WHERE product_id IN ${mine}`, [tag]);
  await owner.query('DELETE FROM products WHERE name = $1', [tag]);
  await owner.query('DELETE FROM users WHERE username LIKE $1', [`${tag}%`]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('only admins change stock, and it never goes below zero', async () => {
  const admin = await loginAs('admin');
  const sales = await loginAs('sales');
  const single = { name: 'Bottle', bottles: 1, retail: 5.5, wholesale: 5, deposit: 1 };
  const item = { name: tag, size: '300ml', category: 'Soft drink', reorderLevel: 24, single, bulk: null };
  assert.equal((await call('/products', item, sales)).status, 403);
  const { id } = await (await call('/products', item, admin)).json();
  const move = (reason, quantity) => call(`/products/${id}/stock`, { reason, quantity }, admin);
  assert.equal((await move('received', 48)).status, 200);
  assert.equal((await move('damaged', 49)).status, 400);
  assert.equal((await move('count', 40)).status, 200);
  const list = await (await call('/products', undefined, sales)).json();
  assert.equal(list.find((p) => p.id === id).stock, 40);
});
