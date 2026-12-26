import { useEffect, useState } from 'react';
import { api } from './api';
import { LoginHistory } from './LoginHistory';
import { ToDo } from './ToDo';
import { Portal } from './Portal';

const cedis = (value) => `GH₵ ${Number(value).toFixed(2)}`;
const shortcuts = [
  // [text, page, opens a new form, roles, colour, icon path]
  ['New order', 'orders', true, ['sales', 'accounts', 'admin'], '#7c3aed', 'M12 5v14M5 12h14'],
  ['Receive payment', 'payments', false, ['accounts'], '#059669', 'M3 7h18v10H3zM12 10v4'],
  [
    'Add customer',
    'customers',
    true,
    ['sales', 'accounts', 'admin'],
    '#0284c7',
    'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M19 8v6M16 11h6',
  ],
  [
    'Products',
    'products',
    false,
    ['sales', 'accounts', 'admin'],
    '#db2777',
    'M4 8l8-5 8 5v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9',
  ],
  [
    'Purchases',
    'purchases',
    false,
    ['accounts', 'admin'],
    '#ea580c',
    'M3 5h3l2 11h11l2-8H7M9 20h.01M18 20h.01',
  ],
  [
    'Deliveries',
    'deliveries',
    false,
    ['admin', 'distributor'],
    '#14603f',
    'M2 6h12v10H2zM14 10h4l3 3v3h-7M6 19h.01M17 19h.01',
  ],
];

function Chart({ days }) {
  const max = Math.max(1, ...days.flatMap((d) => [d.sales, d.received]));
  return (
    <div className="tile">
      <h3>Last 7 days</h3>
      <small>
        <span style={{ color: '#14603f' }}>■ Invoiced</span> &nbsp;{' '}
        <span style={{ color: '#e8a317' }}>■ Received</span>
      </small>
      <svg viewBox="0 0 700 220" role="img" aria-label="Daily invoiced and received amounts">
        {days.map((d, i) => (
          <g key={d.day} transform={`translate(${i * 100 + 15}, 0)`}>
            {[
              [d.sales, '#14603f', 0],
              [d.received, '#e8a317', 36],
            ].map(([value, colour, x]) => (
              <rect
                key={x}
                x={x}
                y={190 - (value / max) * 180}
                width="32"
                height={(value / max) * 180}
                fill={colour}
                rx="3"
              >
                <title>{cedis(value)}</title>
              </rect>
            ))}
            <text x="34" y="212" textAnchor="middle" fontSize="14" fill="#5d6b63">
              {d.day}
            </text>
          </g>
        ))}
        <line x1="0" y1="190" x2="700" y2="190" stroke="#c5cfc7" />
      </svg>
    </div>
  );
}

function Recent({ title, rows }) {
  return (
    <div className="tile">
      <h3>{title}</h3>
      {rows.length === 0 && <small>Nothing yet</small>}
      {rows.map((r, i) => (
        <div className="item" key={i}>
          <span>
            {r.invoice} <small>{r.name}</small>
          </span>
          <span>
            {cedis(r.amount)} <small>{r.status.replace(/_/g, ' ')}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

export function Dashboard({ user, go }) {
  const role = user.role === 'super_admin' ? 'admin' : user.role;
  const [data, setData] = useState();
  const [error, setError] = useState('');
  useEffect(() => {
    if (role !== 'customer') api('/summary').then(setData, (e) => setError(e.message));
  }, [role]);

  if (role === 'customer')
    return (
      <>
        <Portal name={user.fullName} />
        <LoginHistory />
      </>
    );
  const canSearch = ['admin', 'accounts', 'sales'].includes(role);
  const search = (page) => (e) => {
    e.preventDefault();
    go(page, { query: new FormData(e.currentTarget).get('q') });
  };
  return (
    <section>
      <h1>Hi {user.fullName.split(' ')[0]}</h1>
      <p className="muted">{new Date().toLocaleDateString('en-GB', { dateStyle: 'full' })}</p>
      {error && <p role="alert">{error}</p>}
      {canSearch && (
        <div className="searches">
          {[
            ['orders', 'Search invoices'],
            ['customers', 'Search customers'],
          ].map(([page, text]) => (
            <form key={page} onSubmit={search(page)}>
              <input name="q" placeholder={`${text}, then press Enter`} aria-label={text} />
            </form>
          ))}
        </div>
      )}
      <div className="tiles">
        {shortcuts
          .filter(([, , , roles]) => roles.includes(role) || user.role === 'super_admin')
          .map(([text, page, fresh, , colour, path]) => (
            <button className="tile shortcut" key={text} onClick={() => go(page, { fresh })}>
              <svg
                viewBox="0 0 24 24"
                width="32"
                height="32"
                fill="none"
                stroke={colour}
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d={path} />
              </svg>
              {text}
            </button>
          ))}
      </div>
      <div className="tiles">
        {data?.tiles.map(([name, value, kind]) => (
          <div className="tile" key={name}>
            <small>{name}</small>
            <strong className="figure">{kind === 'money' ? cedis(value) : value}</strong>
          </div>
        ))}
      </div>
      <div className="boards">
        <ToDo role={role} go={go} />
        {data?.chart && <Chart days={data.chart} />}
        {data?.recent && <Recent title="Recent invoices" rows={data.recent} />}
        {data?.payments && <Recent title="Recent payments" rows={data.payments} />}
        <LoginHistory />
      </div>
    </section>
  );
}
