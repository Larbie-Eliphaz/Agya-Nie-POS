import express from 'express';
import helmet from 'helmet';
import { pool } from './db.js';

export const app = express();
app.use(helmet());
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT name FROM branches ORDER BY created_at LIMIT 1');
    res.json({ status: 'ok', branch: rows[0]?.name ?? null });
  } catch (err) {
    console.error(err);
    res.status(503).json({ status: 'database_unavailable' });
  }
});
