import { Router } from 'express';
import { audit, requireAuth, requireRole } from './auth.js';
import { runBackup, status } from './backup.js';

// Super admin only.
export const backups = Router();
backups.use(requireAuth, requireRole());
backups.get('/', async (_req, res) => void res.json(await status()));
backups.post('/', async (req, res) => {
  await audit(req, res.locals.user.id, 'backup_requested');
  res.json(await runBackup(true));
});
