import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { api } from './api';
import { Users } from './Users';
import { Dashboard } from './Dashboard';
import { Debtors } from './Debtors';
import { Accounts } from './Accounts';
import { Reports } from './Reports';
import { Returns } from './Returns';
import { Backups } from './Backups';
import { Products } from './Products';
import { Partners } from './Partners';
import { Purchases } from './Purchases';
import { Orders } from './Orders';
import { Payments } from './Payments';
import { Deliveries } from './Deliveries';

const dashboards = {
  super_admin: { title: 'Super admin', items: ['Whole business', 'Settings', 'Backups', 'Audit log'] },
  admin: { title: 'Admin', items: ['Staff', 'Stock', 'Customers', 'Approvals'] },
  accounts: { title: 'Accounts', items: ['Payments', 'Debtors', 'Creditors', 'Expenses'] },
  sales: { title: 'Sales', items: ['New order', 'My orders'] },
  distributor: { title: 'Deliveries', items: ['Pending', 'Completed'] },
  customer: { title: 'My account', items: ['Orders', 'Receipts', 'Balance'] },
};

function PasswordForm({ change, onDone }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(change ? '/auth/password' : '/auth/login', Object.fromEntries(new FormData(e.currentTarget)));
      announceLogin();
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <h1>{change ? 'Choose a new password' : 'Agya nie POS'}</h1>
        <label>
          {change ? 'Current password' : 'Username'}
          <input
            name={change ? 'current' : 'username'}
            type={change ? 'password' : 'text'}
            required
            autoFocus
          />
        </label>
        <label>
          {change ? 'New password (10 or more characters)' : 'Password'}
          <input name={change ? 'next' : 'password'} type="password" required minLength={change ? 10 : 1} />
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy}>{change ? 'Save password' : 'Log in'}</button>
        <small>Powered by Aenex Tech</small>
      </form>
    </div>
  );
}

// All tabs in a browser share one login. When it changes, the other tabs reload to match.
const announceLogin = () => {
  try {
    localStorage.setItem('agyanie-session', String(Date.now()));
  } catch {
    /* storage unavailable: the tab keeps working */
  }
};
addEventListener('storage', (e) => e.key === 'agyanie-session' && location.reload());

function App() {
  const [user, setUser] = useState();
  const [page, setPage] = useState('home');
  const [options, setOptions] = useState({});
  const go = (next, opts = {}) => {
    setOptions(opts);
    setPage(next);
  };
  const load = useCallback(() => void api('/auth/me').then(setUser, () => setUser(null)), []);
  const logout = useCallback(
    () =>
      void api('/auth/logout', {}).finally(() => {
        announceLogin();
        setUser(null);
      }),
    [],
  );
  useEffect(load, [load]);

  useEffect(() => {
    if (!user) return;
    let timer = setTimeout(logout, 30 * 60_000);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(logout, 30 * 60_000);
    };
    const events = ['pointerdown', 'keydown'];
    events.forEach((name) => addEventListener(name, reset));
    return () => {
      clearTimeout(timer);
      events.forEach((name) => removeEventListener(name, reset));
    };
  }, [user, logout]);

  if (user === undefined) return <p>Loading…</p>;
  if (!user) return <PasswordForm key="login" change={false} onDone={load} />;
  if (user.mustChangePassword) return <PasswordForm key="change" change onDone={load} />;
  const dashboard = dashboards[user.role];
  const canManage = user.role === 'admin' || user.role === 'super_admin';
  const canSeeStock = canManage || user.role === 'accounts' || user.role === 'sales';
  const canSeeSuppliers = canManage || user.role === 'accounts';
  const canDeliver = canManage || user.role === 'distributor';
  const current =
    (page === 'reports' && user.role !== 'customer') ||
    (page === 'backups' && user.role === 'super_admin') ||
    (page === 'returns' && canSeeSuppliers) ||
    (page === 'accounts' && canSeeSuppliers) ||
    (page === 'debtors' && canSeeSuppliers) ||
    (page === 'deliveries' && canDeliver)
      ? page
      : (page === 'customers' && canSeeStock) ||
          (page === 'suppliers' && canSeeSuppliers) ||
          (page === 'purchases' && canSeeSuppliers) ||
          (page === 'orders' && canSeeStock) ||
          (page === 'payments' && canSeeSuppliers)
        ? page
        : (page === 'users' && canManage) || (page === 'products' && canSeeStock)
          ? page
          : 'home';
  const nav = (id, text) => (
    <button className={current === id ? 'active' : ''} onClick={() => go(id)}>
      {text}
    </button>
  );
  return (
    <div className="layout">
      <aside>
        <strong>Agya nie</strong>
        {nav('home', 'Dashboard')}
        {canSeeStock && nav('orders', 'Orders')}
        {canSeeSuppliers && nav('payments', 'Payments')}
        {canSeeSuppliers && nav('returns', 'Returns')}
        {canSeeSuppliers && nav('debtors', 'Debtors')}
        {canSeeSuppliers && nav('accounts', 'Accounts')}
        {user.role !== 'customer' && nav('reports', 'Reports')}
        {canDeliver && nav('deliveries', 'Deliveries')}
        {canSeeStock && nav('products', 'Products')}
        {canSeeStock && nav('customers', 'Customers')}
        {canSeeSuppliers && nav('suppliers', 'Suppliers')}
        {canSeeSuppliers && nav('purchases', 'Purchases')}
        {canManage && nav('users', 'Users')}
        {user.role === 'super_admin' && nav('backups', 'Backups')}
        <small>Powered by Aenex Tech</small>
      </aside>
      <div className="content">
        <header>
          <span>
            {user.fullName} <span className="muted">({dashboard.title})</span>
          </span>
          <button onClick={logout}>Log out</button>
        </header>
        <main>
          {current === 'backups' ? (
            <Backups />
          ) : current === 'returns' ? (
            <Returns role={user.role} />
          ) : current === 'reports' ? (
            <Reports role={user.role} />
          ) : current === 'accounts' ? (
            <Accounts role={user.role} />
          ) : current === 'debtors' ? (
            <Debtors role={user.role} />
          ) : current === 'deliveries' ? (
            <Deliveries canAssign={canManage} />
          ) : current === 'payments' ? (
            <Payments role={user.role} />
          ) : current === 'orders' ? (
            <Orders canApprove={canManage} role={user.role} initial={options} />
          ) : current === 'purchases' ? (
            <Purchases />
          ) : current === 'customers' || current === 'suppliers' ? (
            <Partners key={current} kind={current} role={user.role} initial={options} />
          ) : current === 'users' ? (
            <Users />
          ) : current === 'products' ? (
            <Products canEdit={canManage} canSeeHistory={canManage || user.role === 'accounts'} />
          ) : (
            <Dashboard user={user} go={go} />
          )}
        </main>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
