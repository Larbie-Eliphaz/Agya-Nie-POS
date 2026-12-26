import { fileURLToPath } from 'node:url';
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
app.set('trust proxy', 'loopback'); // the HTTPS proxy on this PC passes on each device's address
app.use(express.json({ limit: '100kb' }));

// Other websites cannot send this header to us, which blocks forged requests (CSRF).
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.get('x-requested-with') !== 'pos')
    return void res.status(403).json({ error: 'Blocked.' });
  next();
});
// On the shop PC one program serves both the screens (after "npm run build") and the data.
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(fileURLToPath(new URL('../../client/dist', import.meta.url))));
}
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

// Turns technical faults into words staff can act on. Details stay in the server's terminal.
const problems = {
  ECONNREFUSED: [503, 'The database is not running. Tell the administrator.'],
  '28P01': [503, 'The database password is wrong. Tell the administrator.'],
  '42P01': [500, 'The database needs updating (run the migrations).'],
  42703: [500, 'The database needs updating (run the migrations).'],
  42501: [500, 'The system lacks permission in the database. Tell the administrator.'],
  23505: [409, 'This has already been recorded.'],
  23503: [409, 'This is linked to a record that no longer exists.'],
  23514: [400, 'One of the values is not allowed. Check what you entered.'],
  22003: [400, 'A number is too large.'],
};
const onError = (err, _req, res, _next) => {
  console.error(err);
  if (err.type === 'entity.parse.failed')
    return void res.status(400).json({ error: 'The request was not understood.' });
  const [status, error] = problems[err.code] ?? [
    500,
    'Something went wrong on the server. Try again, and tell the administrator if it continues.',
  ];
  res.status(status).json({ error });
};
app.use(onError);
