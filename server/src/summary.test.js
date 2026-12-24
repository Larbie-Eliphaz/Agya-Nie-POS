import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import argon2 from 'argon2';
import pg from 'pg';
import { app } from './app.js';
import { pool } from './db.js';

const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const tag = `s${Date.now()}`;
const password = 'temporary-pass-1';

after(async () => {
  await owner.query('DELETE FROM users WHERE username LIKE $1', [`${tag}%`]);
  await Promise.all([owner.end(), pool.end()]);
  server.close();
});

test('money owed is shown to accounts but not to sales', async () => {
  for (const role of ['accounts', 'sales']) {
    await owner.query(
      `INSERT INTO users (username, full_name, role, password_hash, branch_id, must_change_password)
       VALUES ($1,'Test',$2,$3,(SELECT id FROM branches LIMIT 1),false)`,
      [tag + role, role, await argon2.hash(password)],
    );
    const login = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'pos' },
      body: JSON.stringify({ username: tag + role, password }),
    });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const data = await (await fetch(`${base}/summary`, { headers: { cookie } })).json();
    assert.equal(
      data.tiles.some(([name]) => name === 'Amount owed'),
      role === 'accounts',
    );
    assert.equal(Boolean(data.chart), role === 'accounts');
  }
});
