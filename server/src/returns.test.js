import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const tag = `e${Date.now()}`;
const password = 'temporary-pass-1';
const headers = { 'content-type': 'application/json', 'x-requested-with': 'pos' };
const call = (path, body, cookie = '') =>
  fetch(base + path, { method: 'POST', headers: { ...headers, cookie }, body: JSON.stringify(body) });
const one = async (sql, values) => (await owner.query(sql, values)).rows[0].id;
let branchId;
async function loginAs(role) {
  await owner.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id, must_change_password)
     VALUES ($1,'Test',$2,$3,$4,false)`,
    [tag + role, role, await argon2.hash(password), branchId],
  );
  return (await call('/auth/login', { username: tag + role, password })).headers
    .get('set-cookie')
    .split(';')[0];
}

after(async () => {
  const mine = '(SELECT id FROM orders WHERE branch_id = $1)';
  for (const sql of [
    `DELETE FROM returns WHERE order_id IN ${mine}`,
    `DELETE FROM payments WHERE order_id IN ${mine}`,
    'DELETE FROM orders WHERE branch_id = $1',
    'DELETE FROM stock_movements WHERE branch_id = $1',
    'DELETE FROM account_entries WHERE branch_id = $1',
    'DELETE FROM users WHERE branch_id = $1',
    'DELETE FROM branches WHERE id = $1',
  ])
    await owner.query(sql, [branchId]);
  await owner.query('DELETE FROM products WHERE name = $1', [tag]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('lost bottles are kept from the deposit, and drink returns need approval', async () => {
  branchId = await one('INSERT INTO branches (name) VALUES ($1) RETURNING id', [tag]);
  const clerk = await loginAs('sales');
  const cashier = await loginAs('accounts');
  const pay = async (id) => (await call(`/returns/${id}/pay`, {}, cashier)).json();
  const admin = await loginAs('admin');
  const productId = await one(`INSERT INTO products (name, category) VALUES ($1,'x') RETURNING id`, [tag]);
  const orderId = await one(
    `INSERT INTO orders (branch_id, customer_name, payment_type, fulfilment, status, released_at)
     VALUES ($1,'x','cash','pickup','released',now()) RETURNING id`,
    [branchId],
  );
  // Two crates of 24: drinks 160, deposit 34 each (bottle 1, crate 10).
  const itemId = await one(
    `INSERT INTO order_items (order_id, product_id, description, unit_bottles, quantity, unit_price, unit_deposit, bottle_deposit)
     VALUES ($1,$2,'x',24,2,160,34,1) RETURNING id`,
    [orderId, productId],
  );
  // The screen's "still holding" figures come from this list.
  const list = await (await fetch(`${base}/returns`, { headers: { cookie: clerk } })).json();
  const held = list.orders.find((o) => o.id === orderId).items[0];
  assert.deepEqual([held.bottles, held.crates], [48, 2]);
  const send = (kind, line, extra = {}) =>
    call('/returns', { orderId, kind, refundTo: 'cash', lines: [{ itemId, ...line }], ...extra }, clerk);

  const empties = await (await send('empties', { bottlesBack: 20, bottlesLost: 4, cratesBack: 1 })).json();
  assert.equal((await call(`/returns/${empties.id}/pay`, {}, cashier)).status, 409); // not yet approved
  await call(`/returns/${empties.id}/approve`, {}, admin);
  assert.equal((await pay(empties.id)).cash, 30); // 20 bottles + 1 crate; 4 cedis kept
  assert.equal((await send('goods', { units: 2 }, { reason: 'expired' })).status, 400);
  const goods = await (await send('goods', { units: 1 }, { reason: 'wrong_product' })).json();
  assert.equal((await call(`/returns/${goods.id}/approve`, {}, clerk)).status, 403);
  assert.equal((await call(`/returns/${goods.id}/approve`, {}, admin)).status, 200);
  assert.equal((await pay(goods.id)).cash, 194);
  assert.equal((await call(`/returns/${goods.id}/pay`, {}, cashier)).status, 409); // only once
  const stock = await owner.query(
    'SELECT sum(quantity)::int AS n FROM stock_movements WHERE product_id = $1',
    [productId],
  );
  assert.equal(stock.rows[0].n, 24);
});
