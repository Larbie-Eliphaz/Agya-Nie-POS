import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';
import { reports } from './report-data.js';

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const tag = `r${Date.now()}`;
const password = 'temporary-pass-1';

after(async () => {
  await owner.query('DELETE FROM users WHERE username LIKE $1', [`${tag}%`]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

async function loginAs(role) {
  await owner.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id, must_change_password)
     VALUES ($1,$1,$2,$3,(SELECT id FROM branches LIMIT 1),false)`,
    [tag + role, role, await argon2.hash(password)],
  );
  const login = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'pos' },
    body: JSON.stringify({ username: tag + role, password }),
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  return (type, format = 'json') =>
    fetch(`${base}/reports/${type}?period=quarter&date=2026-12-24&format=${format}`, { headers: { cookie } });
}

test('every report downloads, and staff see only themselves', async () => {
  const admin = await loginAs('admin');
  for (const type of Object.keys(reports)) {
    for (const [format, start] of [
      ['xlsx', 'PK'],
      ['pdf', '%PDF'],
    ]) {
      const res = await admin(type, format);
      assert.equal(res.status, 200, `${type} ${format}`);
      assert.ok(
        Buffer.from(await res.arrayBuffer())
          .toString()
          .startsWith(start),
      );
    }
  }
  // Each row must have one value under every heading.
  for (const type of Object.keys(reports)) {
    const { columns, rows } = await (await admin(type)).json();
    for (const row of rows) assert.equal(row.length, columns.length, type);
  }
  const sales = await loginAs('sales');
  assert.equal((await sales('profit')).status, 403);
  const own = await (await sales('employees')).json();
  assert.deepEqual(
    own.rows.map((r) => r[0]),
    [`${tag}sales`],
  );
});
