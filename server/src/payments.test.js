import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';

// Paystack is imitated here, so the test needs no internet and moves no money.
const realFetch = globalThis.fetch;
let charged = 0;
process.env.PAYSTACK_SECRET_KEY = 'sk_test_fake';
globalThis.fetch = (url, options) => {
  if (!String(url).startsWith('https://api.paystack.co')) return realFetch(url, options);
  if (options.body) charged = JSON.parse(options.body).amount;
  const data = {
    status: 'success',
    amount: charged,
    currency: 'GHS',
    authorization_url: 'https://checkout.test/x',
  };
  return Promise.resolve(new Response(JSON.stringify({ status: true, data })));
};

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const tag = `m${Date.now()}`;
const password = 'temporary-pass-1';
const call = (path, body, cookie = '') =>
  fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'pos', cookie },
    body: body && JSON.stringify(body),
  });
const one = async (sql, value = tag) => (await owner.query(sql, [value])).rows[0].id;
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
  const mine = '(SELECT id FROM orders WHERE customer_name = $1)';
  await owner.query(`DELETE FROM payments WHERE order_id IN ${mine}`, [tag]);
  await owner.query('DELETE FROM orders WHERE customer_name = $1', [tag]);
  await owner.query(
    'DELETE FROM stock_movements WHERE product_id IN (SELECT id FROM products WHERE name = $1)',
    [tag],
  );
  await owner.query('DELETE FROM products WHERE name = $1', [tag]);
  await owner.query('DELETE FROM users WHERE username LIKE $1', [`${tag}%`]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('goods leave only after confirmed payment', async () => {
  const sales = await loginAs('sales');
  const accounts = await loginAs('accounts');
  const admin = await loginAs('admin');
  const productId = await one(`INSERT INTO products (name, category) VALUES ($1,'Test') RETURNING id`);
  await owner.query(
    `INSERT INTO stock_movements (product_id, branch_id, quantity, reason)
     VALUES ($1,(SELECT id FROM branches LIMIT 1),10,'received')`,
    [productId],
  );
  const orderId = await one(
    `INSERT INTO orders (branch_id, customer_name, payment_type, fulfilment, status, goods_total, created_by)
     VALUES ((SELECT id FROM branches LIMIT 1),$1,'cash','pickup','pending_payment',30,
       (SELECT id FROM users WHERE username = $1 || 'accounts')) RETURNING id`,
  );
  await owner.query(
    `INSERT INTO order_items (order_id, product_id, description, unit_bottles, quantity, unit_price, unit_deposit)
     VALUES ($1,$2,'x',1,3,10,0)`,
    [orderId, productId],
  );
  const pay = (method, amount, cookie = accounts, reference = '') =>
    call('/payments', { orderId, method, amount, payer: 'Ama', reference }, cookie);
  const release = () => call(`/orders/${orderId}/release`, {}, sales);

  assert.equal((await pay('cash', 10, sales)).status, 403);
  assert.equal((await pay('cash', 10)).status, 201);
  assert.equal((await release()).status, 409);
  const manual = await (await pay('mobile_money', 5, accounts, tag)).json();
  assert.equal((await call(`/payments/${manual.id}/approve`, {}, accounts)).status, 403);
  assert.equal((await call(`/payments/${manual.id}/approve`, {}, admin)).status, 200);
  assert.equal((await pay('cash', 20)).status, 400);
  const online = await (await pay('paystack', 15)).json();
  const checked = await (await call(`/payments/${online.id}/check`, {}, accounts)).json();
  assert.equal(checked.status, 'confirmed');
  // An admin releases deliveries only, not goods a customer collects.
  assert.equal((await call(`/orders/${orderId}/release`, {}, admin)).status, 409);
  // The sales desk sees and releases a paid pickup that someone else created.
  const desk = await (await call('/orders', undefined, sales)).json();
  assert.ok(desk.some((o) => o.id === orderId));
  assert.equal((await release()).status, 200);
  assert.equal((await release()).status, 409);
  const { rows } = await owner.query(
    'SELECT sum(quantity)::int AS n FROM stock_movements WHERE product_id=$1',
    [productId],
  );
  assert.equal(rows[0].n, 7);
});
