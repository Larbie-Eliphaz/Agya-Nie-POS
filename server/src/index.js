import { app } from './app.js';
import { config } from './config.js';
import { runBackup } from './backup.js';
import { checkPending } from './payments.js';

// Local only during development. Network access is set up at deployment.
app.listen(config.PORT, '127.0.0.1', () => console.log(`API on http://localhost:${config.PORT}`));

// Confirms Paystack payments even if nobody is watching the screen.
setInterval(() => checkPending().catch((err) => console.error(err.message)), 60_000);

// Every 15 minutes: back up if due, and copy anything missing to the pendrive and cloud.
if (process.env.BACKUP_PASSWORD) {
  const tick = () => runBackup().catch((err) => console.error('Backup:', err.message));
  setTimeout(tick, 30_000);
  setInterval(tick, 15 * 60_000);
}
