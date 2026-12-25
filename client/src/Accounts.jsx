import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { notify as setMessage, confirm, prompt } from './ui';

const cedis = (value) => `GH₵ ${Number(value).toFixed(2)}`;
const names = ['Cash till', 'Mobile money', 'Paystack', 'Bank'];
const options = names.map((n) => <option key={n}>{n}</option>);

export function Accounts({ role }) {
  const canRecord = role === 'accounts' || role === 'super_admin';
  const isAdmin = role === 'admin' || role === 'super_admin';
  const [data, setData] = useState({ balances: [], entries: [], counts: [] });
  const [kind, setKind] = useState(role === 'admin' ? 'opening' : 'expense');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api('/accounts').then(setData, (e) => setMessage(e.message)), []);
  useEffect(() => void load(), [load]);

  async function send(path, body, done, form) {
    setBusy(true);
    try {
      await api(path, body);
      form?.reset();
      setMessage(done);
      await load();
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }

  const submit = (path, question, done) => async (e) => {
    const form = e.currentTarget;
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    if (await confirm(question)) void send(path, body, done, form);
  };

  return (
    <section>
      <h1>Accounts</h1>
      <div className="tiles">
        {data.balances.map(([name, balance]) => (
          <div className="tile" key={name}>
            <small>{name}</small>
            <strong className="figure">{cedis(balance)}</strong>
          </div>
        ))}
      </div>

      <form className="panel" onSubmit={submit('/accounts/entries', 'Save this entry?', 'Entry saved.')}>
        <h2>Record money</h2>
        <label>
          Type
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            {canRecord && <option value="expense">Expense</option>}
            {canRecord && <option value="transfer">Transfer between accounts</option>}
            {isAdmin && <option value="opening">Opening balance</option>}
          </select>
        </label>
        {kind !== 'opening' && (
          <label>
            From<select name="from">{options}</select>
          </label>
        )}
        {kind !== 'expense' && (
          <label>
            To<select name="to">{options}</select>
          </label>
        )}
        <label>
          Amount (GH₵)
          <input name="amount" type="number" min="0.01" step="0.01" required />
        </label>
        <label>
          Description
          <input name="description" required minLength="3" />
          <small>E.g. Electricity, or cash taken to the bank</small>
        </label>
        <div className="row">
          <button disabled={busy}>Save entry</button>
        </div>
      </form>

      {canRecord && (
        <form
          className="panel"
          onSubmit={submit('/accounts/counts', 'Send this cash count for approval?', 'Count sent.')}
        >
          <h2>End-of-day cash count</h2>
          <label>
            Cash counted (GH₵)
            <input name="counted" type="number" min="0" step="0.01" required />
          </label>
          <label>
            Note
            <input name="note" />
            <small>Required if it differs from the till balance</small>
          </label>
          <div className="row">
            <button disabled={busy}>Submit count</button>
          </div>
        </form>
      )}

      <h2>Cash counts</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Expected</th>
              <th>Counted</th>
              <th>Difference</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {data.counts.map((c) => (
              <tr key={c.id}>
                <td>
                  {new Date(c.at).toLocaleString('en-GB')}
                  <div className="muted">{c.by}</div>
                </td>
                <td>{cedis(c.expected)}</td>
                <td>{cedis(c.counted)}</td>
                <td>
                  {cedis(c.difference)}
                  <div className="muted">{c.note}</div>
                </td>
                <td>
                  <span className="badge">{c.status}</span>
                </td>
                <td>
                  {isAdmin &&
                    c.status === 'pending' &&
                    ['approve', 'reject'].map((d) => (
                      <button
                        key={d}
                        disabled={busy}
                        onClick={async () =>
                          (await confirm(`${d} this count?`)) &&
                          send(`/accounts/counts/${c.id}/${d}`, {}, 'Saved.')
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

      <h2>Entries</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Type</th>
              <th>Accounts</th>
              <th>Amount</th>
              <th>Description</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {data.entries.map((x) => (
              <tr key={x.id}>
                <td>
                  {new Date(x.at).toLocaleString('en-GB')}
                  <div className="muted">{x.by}</div>
                </td>
                <td>{x.kind}</td>
                <td>{[x.from, x.to].filter(Boolean).join(' → ')}</td>
                <td>{x.voided ? <s>{cedis(x.amount)}</s> : cedis(x.amount)}</td>
                <td>{x.description}</td>
                <td>
                  {isAdmin && !x.voided && (
                    <button
                      disabled={busy}
                      onClick={async () => {
                        const reason = await prompt('Why is this entry being voided?');
                        if (reason) void send(`/accounts/entries/${x.id}/void`, { reason }, 'Entry voided.');
                      }}
                    >
                      Void
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
