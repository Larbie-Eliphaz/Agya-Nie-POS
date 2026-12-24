import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const tag = `b${Date.now()}`;
const password = 'temporary-pass-1';
const call = (path, body, cookie = '') =>
  fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'pos', cookie },
    body: body && JSON.stringify(body),
  });
const one = async (sql) => (await owner.query(sql, [tag])).rows[0].id;

after(async () => {
  const product = '(SELECT id FROM products WHERE name = $1)';
  await owner.query(`DELETE FROM stock_movements WHERE product_id IN ${product}`, [tag]);
  await owner.query(`DELETE FROM purchases WHERE supplier_id IN (SELECT id FROM suppliers WHERE name = $1)`, [
    tag,
  ]);
  for (const table of ['products', 'suppliers'])
    await owner.query(`DELETE FROM ${table} WHERE name = $1`, [tag]);
  await owner.query('DELETE FROM users WHERE username = $1', [tag]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('a purchase adds stock and totals the cost', async () => {
  await owner.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id, must_change_password)
     VALUES ($1,'Test','accounts',$2,(SELECT id FROM branches LIMIT 1),false)`,
    [tag, await argon2.hash(password)],
  );
  const supplierId = await one(`INSERT INTO suppliers (name, phone) VALUES ($1,'0200000000') RETURNING id`);
  const productId = await one(`INSERT INTO products (name, category) VALUES ($1,'Test') RETURNING id`);
  await owner.query(
    `INSERT INTO product_units (product_id, kind, name, bottles, retail_price, wholesale_price)
     VALUES ($1,'bulk','Crate',24,100,90)`,
    [productId],
  );
  const login = await call('/auth/login', { username: tag, password });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const items = [{ productId, kind: 'bulk', quantity: 3, unitCost: 80.5 }];
  const order = { supplierId, date: '2026-12-24', method: 'cash', items };
  assert.equal((await call('/purchases', order, cookie)).status, 201);
  const [saved] = await (await call('/purchases', undefined, cookie)).json();
  assert.equal(saved.total, '241.50');
  const { rows } = await owner.query(
    'SELECT sum(quantity)::int AS n FROM stock_movements WHERE product_id=$1',
    [productId],
  );
  assert.equal(rows[0].n, 72);
});
