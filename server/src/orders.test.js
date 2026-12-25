import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const tag = `o${Date.now()}`;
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
  await owner.query(`DELETE FROM orders WHERE created_by = (SELECT id FROM users WHERE username = $1)`, [
    tag,
  ]);
  await owner.query(`DELETE FROM stock_movements WHERE product_id IN ${product}`, [tag]);
  for (const table of ['products', 'customers'])
    await owner.query(`DELETE FROM ${table} WHERE name = $1`, [tag]);
  await owner.query('DELETE FROM users WHERE username = $1', [tag]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('orders reserve stock, use server prices and hold excess credit', async () => {
  await owner.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id, must_change_password)
     VALUES ($1,'Test','sales',$2,(SELECT id FROM branches LIMIT 1),false)`,
    [tag, await argon2.hash(password)],
  );
  const productId = await one(`INSERT INTO products (name, category) VALUES ($1,'Test') RETURNING id`);
  await owner.query(
    `INSERT INTO product_units (product_id, kind, name, bottles, retail_price, wholesale_price, deposit)
     VALUES ($1,'single','Bottle',1,10,8,1)`,
    [productId],
  );
  await owner.query(
    `INSERT INTO stock_movements (product_id, branch_id, quantity, reason)
     VALUES ($1,(SELECT id FROM branches LIMIT 1),10,'received')`,
    [productId],
  );
  const customerId = await one(
    `INSERT INTO customers (name, phone, price_type, credit_limit, credit_days)
     VALUES ($1, right($1, 10), 'wholesale', 20, 7) RETURNING id`,
  );
  const login = await call('/auth/login', { username: tag, password });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const place = (quantity, paymentType) =>
    call(
      '/orders',
      { customerId, paymentType, fulfilment: 'pickup', items: [{ productId, kind: 'single', quantity }] },
      cookie,
    );

  const { id } = await (await place(6, 'credit')).json();
  const [saved] = await (await call('/orders', undefined, cookie)).json();
  assert.equal(saved.total, '54.00'); // 6 x (8 wholesale + 1 deposit)
  assert.equal(saved.status, 'awaiting_approval'); // over the limit of 20
  assert.equal((await call(`/orders/${id}/approve`, {}, cookie)).status, 403);
  const refused = await place(5, 'cash');
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).error, /asked for 5 bottles but only 4/); // 6 are reserved
  await call(`/orders/${id}/cancel`, { reason: 'changed mind' }, cookie);
  assert.equal((await place(5, 'cash')).status, 201);
});
