import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decrypt, encrypt, expired } from './backup.js';

test('backups are encrypted and old ones are thinned out', () => {
  process.env.BACKUP_PASSWORD = 'a-long-test-password';
  const secret = encrypt(Buffer.from('shop data'));
  assert.ok(!secret.includes('shop data'));
  assert.equal(decrypt(secret).toString(), 'shop data');
  process.env.BACKUP_PASSWORD = 'the-wrong-password';
  assert.throws(() => decrypt(secret));
  const name = (day) => `agyanie-${day}-1200.enc`;
  const gone = expired(
    ['2026-12-23', '2026-12-01', '2026-11-30', '2025-01-01'].map(name),
    new Date('2026-12-24'),
  );
  assert.deepEqual(gone, [name('2026-11-30'), name('2025-01-01')]);
});
