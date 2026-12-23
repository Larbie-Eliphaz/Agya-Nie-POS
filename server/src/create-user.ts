import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import argon2 from 'argon2';
import { roles } from './auth.js';
import { pool } from './db.js';

let hidden = false;
const output = new Writable({ write: (chunk, _e, done) => { if (!hidden) process.stdout.write(chunk); done(); } });
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
async function ask(question: string, secret = false) {
  process.stdout.write(question);
  hidden = secret;
  const { value } = await lines.next();
  hidden = false;
  if (secret) process.stdout.write('\n');
  return String(value ?? '');
}

try {
  const username = (await ask('Username: ')).trim().toLowerCase();
  const fullName = (await ask('Full name: ')).trim();
  const role = (await ask(`Role (${roles.join(', ')}): `)).trim();
  const password = await ask('Temporary password (10+ characters, hidden): ', true);
  if (!fullName || password.length < 10) throw new Error('Enter a name and a password of 10+ characters.');
  await pool.query(
    `INSERT INTO users (username, full_name, role, password_hash, branch_id)
     VALUES ($1,$2,$3,$4,(SELECT id FROM branches ORDER BY created_at LIMIT 1))`,
    [username, fullName, role, await argon2.hash(password)],
  );
  console.log(`Created ${username}.`);
} catch (err) {
  console.error('Not created:', (err as Error).message);
  process.exitCode = 1;
} finally {
  rl.close();
  await pool.end();
}
