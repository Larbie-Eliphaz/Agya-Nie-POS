import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';
import { flagFor } from './debtors.js';

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const tag = `g${Date.now()}`;
const password = 'temporary-pass-1';

after(async () => {
  const mine = '(SELECT id FROM orders WHERE customer_name = $1)';
  await owner.query(`DELETE FROM payments WHERE order_id IN ${mine}`, [tag]);
  await owner.query('DELETE FROM orders WHERE customer_name = $1', [tag]);
  await owner.query('DELETE FROM customers WHERE name = $1', [tag]);
  await owner.query('DELETE FROM users WHERE username = $1', [tag]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('colours change in steps and repayment clears the oldest invoice first', async () => {
  const b = { yellow: 7, orange: 14, red: 21, dark_red: 28 };
  assert.deepEqual(
    [0, 7, 8, 21, 28, 29].map((d) => flagFor(d, b)),
    ['green', 'yellow', 'orange', 'red', 'dark_red', 'black'],
  );
  await owner.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id, must_change_password)
     VALUES ($1,'Test','accounts',$2,(SELECT id FROM branches LIMIT 1),false)`,
    [tag, await argon2.hash(password)],
  );
  const { rows } = await owner.query(
    `INSERT INTO customers (name, phone) VALUES ($1, right($1, 10)) RETURNING id`,
    [tag],
  );
  const id = rows[0].id;
  for (const days of [2, 30])
    await owner.query(
      `INSERT INTO orders (branch_id, customer_id, customer_name, payment_type, fulfilment, status, goods_total, due_date)
       VALUES ((SELECT id FROM branches LIMIT 1),$1,$2,'credit','pickup','released',100, current_date - $3::int)`,
      [id, tag, days],
    );
  const headers = { 'content-type': 'application/json', 'x-requested-with': 'pos' };
  const login = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ username: tag, password }),
  });
  headers.cookie = login.headers.get('set-cookie').split(';')[0];
  const mine = async () =>
    (await (await fetch(`${base}/debtors`, { headers })).json()).debtors.find((d) => d.id === id);
  assert.equal((await mine()).flag, 'black');
  const paid = await fetch(`${base}/debtors/${id}/repay`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ amount: 150, method: 'cash', payer: 'Ama' }),
  });
  assert.equal(paid.status, 201);
  const left = await mine();
  assert.equal(left.balance, '50.00');
  assert.equal(left.flag, 'yellow');
});
