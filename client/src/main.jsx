import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { api } from './api';
import { Users } from './Users';
import { Dashboard } from './Dashboard';
import { Shell } from './Shell';
import { Login } from './Login';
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
  const signedIn = () => {
    announceLogin();
    load();
  };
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
  if (!user) return <Login key="login" change={false} onDone={signedIn} />;
  if (user.mustChangePassword) return <Login key="change" change onDone={signedIn} />;
  const dashboard = dashboards[user.role];
  const canManage = user.role === 'admin' || user.role === 'super_admin';
  const canSeeStock = canManage || user.role === 'sales';
  const canSeeSuppliers = canManage || user.role === 'accounts';
  const canDeliver = canManage || user.role === 'distributor';
  const current =
    (page === 'reports' && user.role !== 'customer') ||
    (page === 'backups' && canManage) ||
    (page === 'returns' && (canSeeSuppliers || canSeeStock)) ||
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
  const items = [
    ['home', 'Dashboard', true],
    ['orders', 'Orders', canSeeStock],
    ['payments', 'Payments', canSeeSuppliers],
    ['returns', user.role === 'accounts' ? 'Refunds' : 'Returns', canSeeSuppliers || canSeeStock],
    ['debtors', 'Debtors', canSeeSuppliers],
    ['accounts', 'Accounts', canSeeSuppliers],
    ['reports', 'Reports', user.role !== 'customer'],
    ['deliveries', 'Deliveries', canDeliver],
    ['products', 'Products', canSeeStock],
    ['customers', 'Customers', canSeeStock],
    ['suppliers', 'Suppliers', canSeeSuppliers],
    ['purchases', 'Purchases', canSeeSuppliers],
    ['users', 'Users', canManage],
    ['backups', 'Backups', canManage],
  ].filter(([, , allowed]) => allowed);
  return (
    <Shell user={user} role={dashboard.title} items={items} current={current} go={go} onLogout={logout}>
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
    </Shell>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
