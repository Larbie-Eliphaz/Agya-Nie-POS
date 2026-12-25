import express from 'express';
import helmet from 'helmet';
import { auth, requireAuth, requireRole, roles } from './auth.js';
import { pool } from './db.js';
import { users } from './users.js';
import { products } from './products.js';
import { purchases } from './purchases.js';
import { orders } from './orders.js';
import { payments } from './payments.js';
import { deliveries } from './deliveries.js';
import { summary } from './summary.js';
import { debtors } from './debtors.js';
import { accounts } from './accounts.js';
import { reportRoutes } from './reports.js';
import { portal } from './portal.js';
import { returnRoutes } from './returns.js';
import { backups } from './backup-routes.js';
import { customers, suppliers } from './partners.js';

export const app = express();
app.use(helmet());
app.use(express.json({ limit: '100kb' }));

// Other websites cannot send this header to us, which blocks forged requests (CSRF).
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.get('x-requested-with') !== 'pos')
    return void res.status(403).json({ error: 'Blocked.' });
  next();
});
app.use('/api/auth', auth);
app.use('/api/users', users);
app.use('/api/products', products);
app.use('/api/purchases', purchases);
app.use('/api/orders', orders);
app.use('/api/payments', payments);
app.use('/api/deliveries', deliveries);
app.use('/api/summary', summary);
app.use('/api/debtors', debtors);
app.use('/api/accounts', accounts);
app.use('/api/reports', reportRoutes);
app.use('/api/portal', portal);
app.use('/api/returns', returnRoutes);
app.use('/api/backups', backups);
app.use('/api/customers', customers);
app.use('/api/suppliers', suppliers);
for (const role of roles) {
  app.get(`/api/dashboard/${role}`, requireAuth, requireRole(role), (_req, res) => void res.json({ role }));
}

app.get('/api/health', async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT name FROM branches ORDER BY created_at LIMIT 1');
    res.json({ status: 'ok', branch: rows[0]?.name ?? null });
  } catch (err) {
    console.error(err);
    res.status(503).json({ status: 'database_unavailable' });
  }
});

const onError = (err, _req, res, _next) => {
  console.error(err);
  res.status(err.status ?? 500).json({ error: 'Something went wrong. Try again.' });
};
app.use(onError);
