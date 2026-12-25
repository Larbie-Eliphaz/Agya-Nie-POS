import { useEffect, useState } from 'react';
import { api } from './api';

const cedis = (value) => `GH₵ ${Number(value).toFixed(2)}`;
const day = (value) => new Date(value).toLocaleDateString('en-GB');

export function Portal({ name }) {
  const [data, setData] = useState({ orders: [], payments: [] });
  const [error, setError] = useState('');
  useEffect(() => void api('/portal').then(setData, (e) => setError(e.message)), []);
  const owed = data.orders.reduce((sum, o) => sum + Number(o.owed), 0);

  return (
    <section>
      <div className="invoice">
        <h1>{name}</h1>
        {error && <p role="alert">{error}</p>}
        <div className="tiles">
          {[
            ['You owe', cedis(owed)],
            ['Orders', data.orders.length],
            ['Receipts', data.payments.length],
          ].map(([text, value]) => (
            <div className="tile" key={text}>
              <small>{text}</small>
              <strong className="figure">{value}</strong>
            </div>
          ))}
        </div>
        <h3>Orders</h3>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Date</th>
                <th>Items</th>
                <th>Total</th>
                <th>Owed</th>
                <th>Due</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.orders.map((o) => (
                <tr key={o.invoice + o.at}>
                  <td>{o.invoice}</td>
                  <td>{day(o.at)}</td>
                  <td>{o.items}</td>
                  <td>{cedis(o.total)}</td>
                  <td>{cedis(o.owed)}</td>
                  <td>{o.due}</td>
                  <td>{o.status.replace(/_/g, ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>Receipts</h3>
        {data.payments.map((p) => (
          <div className="item" key={p.receipt}>
            <span>
              {p.receipt}, {day(p.at)}, {p.method.replace(/_/g, ' ')}
            </span>
            <span>{cedis(p.amount)}</span>
          </div>
        ))}
        <div className="row">
          <button onClick={() => print()}>Print or save as PDF</button>
        </div>
      </div>
    </section>
  );
}
