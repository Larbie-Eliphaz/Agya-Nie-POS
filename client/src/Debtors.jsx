import { Modal } from './Modal';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { notify as setMessage, confirm } from './ui';

const cedis = (value) => `GH₵ ${Number(value).toFixed(2)}`;
export const flagNames = {
  green: 'Current',
  yellow: 'Due',
  orange: 'Late',
  red: 'Very late',
  dark_red: 'Critical',
  black: 'Blocked',
};
const colours = [
  ['yellow', 'Yellow'],
  ['orange', 'Orange'],
  ['red', 'Red'],
  ['dark_red', 'Dark red'],
];

export function Debtors({ role }) {
  const canReceive = role === 'accounts' || role === 'super_admin';
  const [data, setData] = useState({ debtors: [] });
  const [selected, setSelected] = useState();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const isAdmin = role === 'admin' || role === 'super_admin';
  const [customers, setCustomers] = useState([]);
  useEffect(
    () => void (isAdmin && api('/customers').then(setCustomers, (e) => setMessage(e.message))),
    [isAdmin],
  );

  const load = useCallback(() => api('/debtors').then(setData, (e) => setMessage(e.message)), []);
  useEffect(() => void load(), [load]);

  async function send(e, path, done) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    const what = path.endsWith('/repay') ? 'a repayment' : 'an earlier debt';
    if (body.amount && !(await confirm(`Record ${what} of ${cedis(body.amount)}?`))) return;
    setBusy(true);
    try {
      await api(path, body);
      setSelected(undefined);
      setAdding(false);
      setMessage(done);
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  const total = data.debtors.reduce((sum, d) => sum + Number(d.balance), 0);
  return (
    <section>
      <h1>Debtors</h1>
      <p>
        Total owed by customers: <strong>{cedis(total)}</strong>
      </p>
      {isAdmin && (
        <div className="row">
          <button className="primary" onClick={() => setAdding(true)}>
            Add an earlier debt
          </button>
        </div>
      )}
      {adding && (
        <Modal onClose={() => setAdding(false)}>
          <form className="panel" onSubmit={(e) => send(e, '/debtors/opening', 'Earlier debt added.')}>
            <h2>Add a debt from before this system</h2>
            <label>
              Customer
              <select name="customerId" required defaultValue="">
                <option value="" disabled>
                  Choose
                </option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Amount still owed (GH₵)
              <input name="amount" type="number" min="0.01" step="0.01" required />
            </label>
            <label>
              Date it was due
              <input name="due" type="date" required />
              <small>Sets the colour flag</small>
            </label>
            <div className="row">
              <button disabled={busy}>Add debt</button>
            </div>
          </form>
        </Modal>
      )}
      {selected && (
        <Modal onClose={() => setSelected(undefined)}>
          <div className="invoice">
            <h2>Agya nie: customer statement</h2>
            <p>
              {selected.name}, {selected.phone}
              <br />
              As at {new Date().toLocaleDateString('en-GB')}
            </p>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Due</th>
                    <th>Total</th>
                    <th>Paid</th>
                    <th>Balance</th>
                    <th>Days overdue</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.invoices.map((i) => (
                    <tr key={i.invoice}>
                      <td>{i.invoice}</td>
                      <td>{i.due}</td>
                      <td>{cedis(i.total)}</td>
                      <td>{cedis(i.paid)}</td>
                      <td>{cedis(i.balance)}</td>
                      <td>{i.days}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              <strong>Amount owed: {cedis(selected.balance)}</strong>
            </p>
            {canReceive && (
              <form
                className="row"
                onSubmit={(e) => send(e, `/debtors/${selected.id}/repay`, 'Repayment recorded.')}
              >
                <input
                  name="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="Amount"
                  aria-label="Amount"
                  required
                />
                <select name="method" aria-label="Method">
                  <option value="cash">Cash</option>
                  <option value="mobile_money">Mobile money, manual</option>
                  <option value="bank">Bank transfer, manual</option>
                  <option value="cheque">Cheque, manual</option>
                </select>
                <input name="payer" defaultValue={selected.name} aria-label="Paid by" required />
                <input name="reference" placeholder="Reference (manual)" aria-label="Reference" />
                <button disabled={busy}>Record repayment</button>
              </form>
            )}
            <div className="row">
              <button onClick={() => print()}>Print or save as PDF</button>
              <button onClick={() => setSelected(undefined)}>Close</button>
            </div>
          </div>
        </Modal>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Flag</th>
              <th>Customer</th>
              <th>Owes</th>
              <th>Overdue</th>
              <th>Oldest</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {data.debtors.map((d) => (
              <tr key={d.id}>
                <td>
                  <span className={`badge flag-${d.flag}`}>{flagNames[d.flag]}</span>
                </td>
                <td>
                  {d.name}
                  <div className="muted">{d.phone}</div>
                </td>
                <td>{cedis(d.balance)}</td>
                <td>{cedis(d.overdue)}</td>
                <td>{d.days} days</td>
                <td>
                  <button onClick={() => setSelected(d)}>Statement</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {role === 'super_admin' && data.bands && (
        <form
          className="panel"
          key={JSON.stringify(data.bands)}
          onSubmit={(e) => send(e, '/debtors/bands', 'Colour settings saved.')}
        >
          <h2>Colour settings</h2>
          {colours.map(([key, name]) => (
            <label key={key}>
              {name} up to
              <input name={key} type="number" min="1" defaultValue={data.bands[key]} required />
              <small>days overdue</small>
            </label>
          ))}
          <div className="row">
            <button disabled={busy}>Save colours</button>
          </div>
        </form>
      )}
    </section>
  );
}
