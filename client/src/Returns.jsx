import { Modal } from './Modal';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { notify as setMessage, confirm } from './ui';

const cedis = (value) => `GH₵ ${Number(value).toFixed(2)}`;
const label = (value) => value.replace(/_/g, ' ');

export function Returns({ role }) {
  const canRecord = role === 'sales' || role === 'super_admin';
  const canPay = role === 'accounts' || role === 'super_admin';
  const canApprove = role === 'admin' || role === 'super_admin';
  const [data, setData] = useState({ orders: [], returns: [] });
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState();
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api('/returns').then(setData, (e) => setMessage(e.message)), []);
  useEffect(() => void load(), [load]);

  async function send(path, body) {
    setBusy(true);
    try {
      const result = await api(path, body);
      setOpen(undefined);
      setMessage(
        path === '/returns'
          ? 'Sent for admin approval.'
          : path.endsWith('/approve')
            ? 'Approved. The customer can go to Accounts.'
            : path.endsWith('/reject')
              ? 'Return rejected.'
              : result.cash > 0
                ? `Processed. Hand the customer ${cedis(result.cash)} in cash.`
                : 'Processed against what the customer owes. No cash to pay.',
      );
      await load();
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function save(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    const keys = ['units', 'bottlesBack', 'bottlesLost', 'cratesBack', 'cratesLost'];
    const lines = open.items.map((i) => ({
      itemId: i.id,
      ...Object.fromEntries(keys.map((k) => [k, Number(f[`${i.id}.${k}`] || 0)])),
    }));
    if (await confirm('Record this return?'))
      void send('/returns', {
        orderId: open.id,
        kind: open.kind,
        refundTo: f.refundTo,
        reason: f.reason ?? '',
        lines,
      });
  }

  const field = (item, key, text, max) => (
    <label>
      {text}
      <input name={`${item.id}.${key}`} type="number" min="0" max={max} />
      {max !== undefined && <small>{max} still out</small>}
    </label>
  );
  const shown = data.orders.filter((o) =>
    `${o.invoice} ${o.customer}`.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <section>
      <h1>{role === 'accounts' ? 'Refunds' : 'Returns and empties'}</h1>
      {open && (
        <Modal onClose={() => setOpen(undefined)}>
          <form className="panel" key={open.id + open.kind} onSubmit={save}>
            <h2>
              {open.kind === 'empties' ? 'Empties' : 'Returned drinks'}: {open.invoice}, {open.customer}
            </h2>
            {open.items.map((i) => (
              <div className="row line" key={i.id}>
                <strong>{i.description}</strong>
                {open.kind === 'goods' ? (
                  field(i, 'units', `Quantity returned (bought ${i.quantity})`)
                ) : (
                  <>
                    {i.bottles > 0 && field(i, 'bottlesBack', 'Good bottles back', i.bottles)}
                    {i.bottles > 0 && field(i, 'bottlesLost', 'Lost or damaged bottles', i.bottles)}
                    {i.crates > 0 && field(i, 'cratesBack', 'Good crates or boxes back', i.crates)}
                    {i.crates > 0 && field(i, 'cratesLost', 'Lost or damaged crates or boxes', i.crates)}
                  </>
                )}
              </div>
            ))}
            {open.kind === 'goods' && (
              <label>
                Reason
                <select name="reason">
                  <option value="wrong_product">Wrong product delivered</option>
                  <option value="expired">Expired</option>
                </select>
                <small>Within 3 days only</small>
              </label>
            )}
            <label>
              Give value back as
              <select name="refundTo">
                <option value="cash">Cash</option>
                <option value="debt">Reduce what they owe</option>
              </select>
              <small>Any unpaid part of this invoice is reduced first</small>
            </label>
            <div className="row">
              <button disabled={busy}>Save</button>
              <button type="button" onClick={() => setOpen(undefined)}>
                Close
              </button>
            </div>
          </form>
        </Modal>
      )}
      {canRecord && (
        <>
          <div className="row">
            <input
              aria-label="Search invoices"
              placeholder="Search invoice or customer"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Customer</th>
                  <th>Still holding</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((o) => {
                  const bottles = o.items.reduce((sum, i) => sum + i.bottles, 0);
                  const crates = o.items.reduce((sum, i) => sum + i.crates, 0);
                  return (
                    <tr key={o.id}>
                      <td>{o.invoice}</td>
                      <td>{o.customer}</td>
                      <td>
                        {bottles} bottles, {crates} crates
                      </td>
                      <td>
                        {(bottles > 0 || crates > 0) && (
                          <button onClick={() => setOpen({ ...o, kind: 'empties' })}>Empties</button>
                        )}
                        {o.recent && (
                          <button onClick={() => setOpen({ ...o, kind: 'goods' })}>Return drinks</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <h2>Recent returns</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Invoice</th>
              <th>Type</th>
              <th>Value back</th>
              <th>Fee kept</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {data.returns.map((r) => (
              <tr key={r.id}>
                <td>
                  {new Date(r.at).toLocaleString('en-GB')}
                  <div className="muted">{r.by}</div>
                </td>
                <td>
                  {r.invoice}
                  <div className="muted">{r.customer}</div>
                </td>
                <td>
                  {r.kind} {label(r.reason)}
                </td>
                <td>{cedis(r.refund)}</td>
                <td>{cedis(r.fee)}</td>
                <td>
                  <span className="badge">{r.status}</span>
                </td>
                <td>
                  {canPay && r.status === 'approved' && (
                    <button
                      disabled={busy}
                      onClick={async () =>
                        (await confirm(`Process this refund of ${cedis(r.refund)}?`)) &&
                        send(`/returns/${r.id}/pay`, {})
                      }
                    >
                      Process refund
                    </button>
                  )}
                  {canApprove &&
                    r.status === 'pending' &&
                    ['approve', 'reject'].map((d) => (
                      <button
                        key={d}
                        disabled={busy}
                        onClick={async () =>
                          (await confirm(`${d} this return?`)) && send(`/returns/${r.id}/${d}`, {})
                        }
                      >
                        {d === 'approve' ? 'Approve' : 'Reject'}
                      </button>
                    ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
