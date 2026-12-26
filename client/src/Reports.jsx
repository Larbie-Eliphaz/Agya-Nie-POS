import { useEffect, useState } from 'react';
import { api } from './api';

const types = [
  ['sales', 'Sales'],
  ['payments', 'Payments'],
  ['profit', 'Profit and loss'],
  ['trend', 'Profit, 6 months'],
  ['stock', 'Stock'],
  ['purchases', 'Purchases'],
  ['expenses', 'Expenses'],
  ['debtors', 'Debtors'],
  ['employees', 'Employee activity'],
];

// Bars above the line are profit, below it loss.
function ProfitChart({ rows }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r[3])));
  return (
    <svg viewBox="0 0 600 240" role="img" aria-label="Net profit by month">
      <line x1="0" y1="110" x2="600" y2="110" stroke="#c5cfc7" />
      {rows.map(([month, , , net], i) => {
        const height = (Math.abs(net) / max) * 100;
        return (
          <g key={month}>
            <rect
              x={i * 100 + 25}
              y={net >= 0 ? 110 - height : 110}
              width="50"
              height={height}
              fill={net >= 0 ? '#14603f' : '#d32f2f'}
            >
              <title>GH₵ {net.toFixed(2)}</title>
            </rect>
            <text x={i * 100 + 50} y="232" textAnchor="middle" fontSize="13">
              {month}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function Reports({ role }) {
  const staffOnly = role === 'sales' || role === 'distributor';
  const [type, setType] = useState(staffOnly ? 'employees' : 'sales');
  const [period, setPeriod] = useState('month');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [data, setData] = useState();
  const [error, setError] = useState('');
  const url = `/reports/${type}?period=${period}&date=${date}`;

  useEffect(() => {
    let current = true;
    setData(undefined);
    setError('');
    if (date)
      api(url).then(
        (d) => current && setData({ ...d, type }),
        (e) => current && setError(e.message),
      );
    return () => (current = false);
  }, [url, date, type]);

  return (
    <section>
      <h1>Reports</h1>
      <div className="row">
        <select aria-label="Report" value={type} onChange={(e) => setType(e.target.value)}>
          {types
            .filter(
              ([key]) => (!staffOnly || key === 'employees') && !(role === 'accounts' && key === 'stock'),
            )
            .map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
        </select>
        <select aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value)}>
          {['day', 'week', 'month', 'quarter', 'year'].map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Any date in the period"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <a className="download" href={`/api${url}&format=xlsx`}>
          Excel
        </a>
        <a className="download" href={`/api${url}&format=pdf`}>
          PDF
        </a>
      </div>
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <p className="muted">
            {data.title}, {data.subtitle}
          </p>
          {data.type === 'trend' && (
            <div className="invoice">
              <ProfitChart rows={data.rows} />
            </div>
          )}
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {data.columns.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((value, j) => (
                      <td key={j}>
                        {typeof value === 'number' && data.columns[j].includes('GHS')
                          ? value.toFixed(2)
                          : value}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.rows.length === 0 && <p>Nothing recorded for this period.</p>}
        </>
      )}
    </section>
  );
}
