import { spawnSync } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { decrypt, pgTool, runBackup } from './backup.js';

const [command, file, database] = process.argv.slice(2);
if (command === 'backup') {
  console.log(await runBackup(true));
} else if (command === 'restore' && file && /^[A-Za-z0-9_]+$/.test(database ?? '')) {
  // Always restores into a NEW database, so a mistake cannot overwrite the live one.
  const plain = 'restore.tmp';
  await writeFile(plain, decrypt(await readFile(file)));
  try {
    const run = (tool, args) => {
      if (
        spawnSync(pgTool(tool), ['-h', 'localhost', '-U', 'postgres', ...args], { stdio: 'inherit' })
          .status !== 0
      )
        throw new Error(`${tool} failed`);
    };
    run('createdb', ['-O', 'pos_owner', database]);
    run('pg_restore', ['--exit-on-error', '-d', database, plain]);
    console.log(`Restored into ${database}. To use it, put that name in both database lines of .env.`);
  } finally {
    await rm(plain, { force: true });
  }
} else {
  console.log('Use: npm run backup   or   npm run restore -- <backup file> <new database name>');
  process.exitCode = 1;
}
