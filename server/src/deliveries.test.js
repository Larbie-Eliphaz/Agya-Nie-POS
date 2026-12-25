import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const tag = `d${Date.now()}`;
const password = 'temporary-pass-1';
const call = (path, body, cookie = '') =>
  fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'pos', cookie },
    body: body && JSON.stringify(body),
  });
async function person(name, role) {
  const { rows } = await owner.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id, must_change_password)
     VALUES ($1,'Test',$2,$3,(SELECT id FROM branches LIMIT 1),false) RETURNING id`,
    [tag + name, role, await argon2.hash(password)],
  );
  const res = await call('/auth/login', { username: tag + name, password });
  return { id: rows[0].id, cookie: res.headers.get('set-cookie').split(';')[0] };
}

after(async () => {
  const mine = '(SELECT id FROM orders WHERE customer_name = $1)';
  await owner.query(`DELETE FROM deliveries WHERE order_id IN ${mine}`, [tag]);
  await owner.query('DELETE FROM orders WHERE customer_name = $1', [tag]);
  await owner.query('DELETE FROM users WHERE username LIKE $1', [`${tag}%`]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('only the assigned distributor confirms, after release', async () => {
  const admin = await person('admin', 'admin');
  const driver = await person('one', 'distributor');
  const other = await person('two', 'distributor');
  const { rows } = await owner.query(
    `INSERT INTO orders (branch_id, customer_name, payment_type, fulfilment, status)
     VALUES ((SELECT id FROM branches LIMIT 1),$1,'cash','delivery','paid') RETURNING id`,
    [tag],
  );
  const orderId = rows[0].id;
  const made = await call('/deliveries', { orderId, distributorId: driver.id }, admin.cookie);
  const { id } = await made.json();
  const done = (who) =>
    call(`/deliveries/${id}/complete`, { delivered: true, receivedBy: 'Ama' }, who.cookie);
  const released = await owner.query('SELECT status FROM orders WHERE id = $1', [orderId]);
  assert.equal(released.rows[0].status, 'released'); // assigning released the goods
  assert.equal((await done(other)).status, 409);
  assert.equal((await done(driver)).status, 200);
  const order = await owner.query('SELECT status FROM orders WHERE id = $1', [orderId]);
  assert.equal(order.rows[0].status, 'delivered');
});
