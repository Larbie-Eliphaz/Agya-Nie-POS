import { execFile } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../../', import.meta.url));
const folder = () => resolve(root, process.env.BACKUP_FOLDER || 'backups');
const NAME = /^agyanie-(\d{4})-(\d\d)-(\d\d)-(\d{4})\.enc$/;
export const pgTool = (name) => (process.env.PG_BIN ? join(process.env.PG_BIN, name) : name);
const HEADER = Buffer.from('AGN1');

const keyFrom = (salt) => {
  const password = process.env.BACKUP_PASSWORD ?? '';
  if (password.length < 12) throw new Error('Set BACKUP_PASSWORD (12 or more characters) in .env');
  return scryptSync(password, salt, 32);
};
export function encrypt(data) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(salt), iv);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([HEADER, salt, iv, body, cipher.getAuthTag()]);
}
export function decrypt(file) {
  if (!file.subarray(0, 4).equals(HEADER)) throw new Error('This is not an Agya nie backup file.');
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(file.subarray(4, 20)), file.subarray(20, 32));
  decipher.setAuthTag(file.subarray(-16));
  return Buffer.concat([decipher.update(file.subarray(32, -16)), decipher.final()]);
}

// Keeps everything from the last 7 days, then one a week for 5 weeks, then one a month for a year.
export function expired(names, now = new Date()) {
  const kept = new Set();
  return names
    .filter((n) => NAME.test(n))
    .sort()
    .reverse()
    .filter((name) => {
      const [, y, m, d] = NAME.exec(name);
      const date = Date.UTC(y, m - 1, d);
      const age = (now - date) / 86_400_000;
      if (age < 8) return false;
      const slot = age < 42 ? `week${Math.floor(date / 604_800_000)}` : age < 366 ? `${y}-${m}` : null;
      if (!slot || kept.has(slot)) return true;
      kept.add(slot);
      return false;
    });
}

const list = async (dir) => (await readdir(dir)).filter((n) => NAME.test(n)).sort();
const prune = async (dir) => Promise.all(expired(await list(dir)).map((n) => rm(join(dir, n))));

// The pendrive is recognised by its AgyaNie-Backups folder, whatever drive letter Windows gives it.
function pendrive() {
  if (process.env.BACKUP_USB_FOLDER)
    return existsSync(process.env.BACKUP_USB_FOLDER) && process.env.BACKUP_USB_FOLDER;
  return [...'DEFGHIJKLMNOPQRSTUVWXYZ'].map((letter) => `${letter}:\\AgyaNie-Backups`).find(existsSync);
}

async function dump() {
  const url = new URL(process.env.MIGRATION_DATABASE_URL);
  const env = { ...process.env, PGPASSWORD: decodeURIComponent(url.password) };
  const stamp = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
  const target = join(folder(), `agyanie-${stamp}.enc`);
  const plain = join(folder(), 'working.tmp');
  try {
    await exec(
      pgTool('pg_dump'),
      [
        '-h',
        url.hostname,
        '-p',
        url.port || '5432',
        '-U',
        decodeURIComponent(url.username),
        '-Fc',
        '-f',
        plain,
        decodeURIComponent(url.pathname.slice(1)),
      ],
      { env },
    );
    await writeFile(`${target}.part`, encrypt(await readFile(plain)));
    await rename(`${target}.part`, target);
  } finally {
    await rm(plain, { force: true });
  }
}

export async function status() {
  try {
    return JSON.parse(await readFile(join(folder(), 'status.json'), 'utf8'));
  } catch {
    return {};
  }
}

let running;
async function work(force) {
  await mkdir(folder(), { recursive: true });
  const state = await status();
  const step = async (name, action) => {
    try {
      if ((await action()) === false) return;
      state[name] = { at: new Date().toISOString() };
    } catch (err) {
      console.error(`Backup (${name}):`, err.message);
      state[name] = { at: state[name]?.at, error: err.message.split('\n')[0].slice(0, 200) };
    }
  };
  const hours = Number(process.env.BACKUP_EVERY_HOURS || 4);
  await step('local', async () => {
    if (!force && state.local?.at && Date.now() - Date.parse(state.local.at) < hours * 3_600_000)
      return false;
    await dump();
    await prune(folder());
  });
  await step('pendrive', async () => {
    const usb = pendrive();
    if (!usb) throw new Error('Pendrive not found. Plug it in.');
    const have = new Set(await list(usb));
    const old = new Set(expired(await list(folder())));
    for (const n of await list(folder()))
      if (!have.has(n) && !old.has(n)) await copyFile(join(folder(), n), join(usb, n));
    await prune(usb);
  });
  await step('cloud', async () => {
    if (!process.env.BACKUP_CLOUD) {
      delete state.cloud; // switched off: no old error is left behind
      return false;
    }
    // "copy" never deletes from the cloud, so losing this PC's files cannot wipe the online ones.
    await exec(
      process.env.RCLONE_PATH || 'rclone',
      ['copy', folder(), process.env.BACKUP_CLOUD, '--include', 'agyanie-*.enc'],
      { timeout: 10 * 60_000 },
    );
  });
  await writeFile(join(folder(), 'status.json'), JSON.stringify(state));
  return state;
}
export function runBackup(force = false) {
  running ??= work(force).finally(() => (running = undefined));
  return running;
}
