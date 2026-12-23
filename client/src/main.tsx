import { StrictMode, useCallback, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

type User = { fullName: string; role: string; mustChangePassword: boolean };

const dashboards: Record<string, { title: string; items: string[] }> = {
  super_admin: { title: 'Super admin', items: ['Whole business', 'Settings', 'Backups', 'Audit log'] },
  admin: { title: 'Admin', items: ['Staff', 'Stock', 'Customers', 'Approvals'] },
  accounts: { title: 'Accounts', items: ['Payments', 'Debtors', 'Creditors', 'Expenses'] },
  sales: { title: 'Sales', items: ['New order', 'My orders'] },
  distributor: { title: 'Deliveries', items: ['Pending', 'Completed'] },
  customer: { title: 'My account', items: ['Orders', 'Receipts', 'Balance'] },
};

async function api(path: string, body?: object) {
  const res = await fetch(`/api${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'pos' },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'Cannot reach the system. Try again.');
  return data;
}

function PasswordForm({ change, onDone }: { change: boolean; onDone: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(change ? '/auth/password' : '/auth/login', Object.fromEntries(new FormData(e.currentTarget)));
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="card" onSubmit={submit}>
      <h1>{change ? 'Choose a new password' : 'Agya nie POS'}</h1>
      <label>
        {change ? 'Current password' : 'Username'}
        <input name={change ? 'current' : 'username'} type={change ? 'password' : 'text'} required autoFocus />
      </label>
      <label>
        {change ? 'New password (10 or more characters)' : 'Password'}
        <input name={change ? 'next' : 'password'} type="password" required minLength={change ? 10 : 1} />
      </label>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>{change ? 'Save password' : 'Log in'}</button>
      <small>Powered by Aenex Tech</small>
    </form>
  );
}

function App() {
  const [user, setUser] = useState<User | null>();
  const load = useCallback(() => void api('/auth/me').then(setUser, () => setUser(null)), []);
  const logout = useCallback(() => void api('/auth/logout', {}).finally(() => setUser(null)), []);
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
  return (
    <main>
      <header>
        <strong>Agya nie POS</strong>
        <span>{user.fullName}</span>
        <button onClick={logout}>Log out</button>
      </header>
      <h1>{dashboard.title}</h1>
      <p>These sections are coming in the next phases.</p>
      <ul>
        {dashboard.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
