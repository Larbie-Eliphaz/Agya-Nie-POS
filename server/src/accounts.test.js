import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const tag = `a${Date.now()}`;
const password = 'temporary-pass-1';
const call = (path, body, cookie = '') =>
  fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'pos', cookie },
    body: body && JSON.stringify(body),
  });
let branchId;
async function loginAs(role) {
  await owner.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id, must_change_password)
     VALUES ($1,'Test',$2,$3,$4,false)`,
    [tag + role, role, await argon2.hash(password), branchId],
  );
  const res = await call('/auth/login', { username: tag + role, password });
  return res.headers.get('set-cookie').split(';')[0];
}

after(async () => {
  for (const table of ['cash_counts', 'account_entries', 'users'])
    await owner.query(`DELETE FROM ${table} WHERE branch_id = $1`, [branchId]);
  await owner.query('DELETE FROM branches WHERE id = $1', [branchId]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('balances are calculated and cash differences need a second person', async () => {
  // A temporary branch keeps this test away from your own figures.
  branchId = (await owner.query('INSERT INTO branches (name) VALUES ($1) RETURNING id', [tag])).rows[0].id;
  const admin = await loginAs('admin');
  const clerk = await loginAs('accounts');
  const add = (body, cookie) => call('/accounts/entries', { description: 'test', ...body }, cookie);
  const till = async () =>
    (await (await call('/accounts', undefined, clerk)).json()).balances.find(([n]) => n === 'Cash till')[1];

  assert.equal((await add({ kind: 'opening', to: 'Cash till', amount: 100 }, clerk)).status, 403);
  await add({ kind: 'opening', to: 'Cash till', amount: 100 }, admin);
  await add({ kind: 'expense', from: 'Cash till', amount: 30 }, clerk);
  await add({ kind: 'transfer', from: 'Cash till', to: 'Bank', amount: 20 }, clerk);
  assert.equal(await till(), '50.00');
  assert.equal((await call('/accounts/counts', { counted: 45 }, clerk)).status, 400);
  const { id } = await (await call('/accounts/counts', { counted: 45, note: 'short change' }, clerk)).json();
  assert.equal((await call(`/accounts/counts/${id}/approve`, {}, clerk)).status, 403);
  assert.equal((await call(`/accounts/counts/${id}/approve`, {}, admin)).status, 200);
  assert.equal(await till(), '45.00');
});
