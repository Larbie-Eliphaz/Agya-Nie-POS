import { Modal } from './Modal';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { notify as setMessage, confirm, prompt, alert } from './ui';
import { flagNames } from './Debtors';

const cedis = (value) => `GH₵ ${Number(value).toFixed(2)}`;
const label = (value) => value.replace(/_/g, ' ');
const blank = () => ({ key: crypto.randomUUID(), productId: '', kind: 'bulk', quantity: '' });

export function Orders({ canApprove, role, initial = {} }) {
  const [list, setList] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [items, setItems] = useState();
  const [customerId, setCustomerId] = useState('');
  const [flags, setFlags] = useState({});
  const [invoice, setInvoice] = useState();
  const [query, setQuery] = useState(initial.query ?? '');
  const [busy, setBusy] = useState(false);

  const fail = useCallback((e) => setMessage(e.message), []);
  const load = useCallback((options) => api('/orders', undefined, options).then(setList, fail), [fail]);
  const [newId, setNewId] = useState();
  // Refreshes every 10 seconds, so the attendant sees when accounts has been paid.
  useEffect(() => {
    load();
    const timer = setInterval(() => load({ quiet: true }), 10_000);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => {
    setInvoice((open) => open && (list.find((o) => o.id === open.id) ?? open));
    const made = list.find((o) => o.id === newId);
    if (made) {
      setInvoice(made);
      setNewId(undefined);
    }
  }, [list, newId]);

  function start() {
    setItems([blank()]);
    setCustomerId('');
    setInvoice(undefined);
    setMessage('');
    api('/customers').then(setCustomers, fail);
    api('/debtors/flags').then(setFlags, fail);
    api('/products').then(setProducts, fail);
  }

  async function send(path, body, done) {
    setBusy(true);
    try {
      const result = await api(path, body);
      if (path === '/orders') setNewId(result.id);
      setItems(undefined);
      setInvoice(undefined);
      setMessage(done);
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  function save(e) {
    e.preventDefault();
    if (shortages.length) return void alert(`This order cannot be made. ${shortages.join(' ')}`);
    const body = { ...Object.fromEntries(new FormData(e.currentTarget)), customerId, items };
    void send('/orders', body, 'Order saved. Print the invoice for the customer.');
  }

  // Opened from the dashboard's "New order" button.
  useEffect(() => {
    if (initial.fresh) start();
  }, []);

  // Bottles asked for, per product, against what is free to sell. The server checks again.
  const shortages = products.flatMap((product) => {
    const asked = (items ?? [])
      .filter((r) => r.productId === product.id)
      .reduce((sum, r) => sum + Number(r.quantity) * (product.units[r.kind]?.bottles ?? 0), 0);
    return asked > product.available
      ? [
          `${product.name} ${product.size}: you asked for ${asked} bottles but only ${Math.max(product.available, 0)} are available.`,
        ]
      : [];
  });

  const customer = customers.find((c) => c.id === customerId);
  const priceKey = customer?.price_type === 'wholesale' ? 'wholesale' : 'retail';
  const unitOf = (r) => products.find((p) => p.id === r.productId)?.units[r.kind];
  const estimate = (items ?? []).reduce((sum, r) => {
    const u = unitOf(r);
    return u ? sum + Number(r.quantity) * (Number(u[priceKey]) + Number(u.deposit)) : sum;
  }, 0);
  const change = (key, patch) =>
    setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const shown = list.filter((o) => `${o.invoice} ${o.customer}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <section>
      <h1>Orders</h1>
      <div className="row">
        <input
          aria-label="Search orders"
          placeholder="Search invoice or customer"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="primary" onClick={start}>
          New order
        </button>
      </div>

      {items && (
        <Modal onClose={() => setItems(undefined)}>
          <form className="panel" onSubmit={save}>
            <h2>New order</h2>
            <label>
              Customer
              <select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">Walk-in customer</option>
                {customers
                  .filter((c) => c.is_active)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone})
                    </option>
                  ))}
              </select>
              <small>Prices: {priceKey}</small>
              {flags[customerId] && flags[customerId].days > 0 && (
                <span className={`badge flag-${flags[customerId].flag}`}>
                  {flagNames[flags[customerId].flag]}: {flags[customerId].days} days overdue
                </span>
              )}
            </label>
            <label>
              Payment
              <select name="paymentType">
                <option value="cash">Cash and carry</option>
                <option value="credit">Credit</option>
              </select>
              <small>Accounts receives all money</small>
            </label>
            <label>
              Collection
              <select name="fulfilment">
                <option value="pickup">Customer collects</option>
                <option value="delivery">Delivery</option>
              </select>
            </label>
            <label>
              Delivery address
              <input name="address" key={customerId} defaultValue={customer?.address} />
              <small>Only for deliveries</small>
            </label>
            {items.map((r) => (
              <div className="row line" key={r.key}>
                <label>
                  Product
                  <select
                    required
                    value={r.productId}
                    onChange={(e) => {
                      const found = products.find((p) => p.id === e.target.value);
                      change(r.key, { productId: found.id, kind: found.units.bulk ? 'bulk' : 'single' });
                    }}
                  >
                    <option value="" disabled>
                      Choose
                    </option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} {p.size} ({p.available} bottles available)
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Unit
                  <select value={r.kind} onChange={(e) => change(r.key, { kind: e.target.value })}>
                    {Object.entries(products.find((p) => p.id === r.productId)?.units ?? {}).map(
                      ([kind, u]) => (
                        <option key={kind} value={kind}>
                          {u.name} at {cedis(u[priceKey])}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <label>
                  Quantity
                  <input
                    type="number"
                    min="1"
                    required
                    value={r.quantity}
                    onChange={(e) => change(r.key, { quantity: e.target.value })}
                  />
                </label>
                {items.length > 1 && (
                  <button type="button" onClick={() => setItems(items.filter((x) => x.key !== r.key))}>
                    Remove
                  </button>
                )}
              </div>
            ))}
            {shortages.map((text) => (
              <p className="warning" key={text}>
                Not enough stock. {text}
              </p>
            ))}
            <div className="row">
              <button type="button" onClick={() => setItems([...items, blank()])}>
                Add another product
              </button>
              <strong>Total with deposits: {cedis(estimate)}</strong>
            </div>
            <div className="row">
              <button disabled={busy}>Save order</button>
              <button type="button" onClick={() => setItems(undefined)}>
                Close
              </button>
            </div>
          </form>
        </Modal>
      )}

      {invoice && (
        <Modal onClose={() => setInvoice(undefined)}>
          <div className="invoice">
            <h2>Agya nie</h2>
            <p>
              Invoice {invoice.invoice}, {new Date(invoice.at).toLocaleString('en-GB')}
              <br />
              Customer: {invoice.customer}
              <br />
              Served by: {invoice.by}
              <br />
              Status: {label(invoice.status)}
              {invoice.due && `, due ${invoice.due}`}
              {invoice.address && (
                <>
                  <br />
                  Deliver to: {invoice.address}
                </>
              )}
            </p>
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Price</th>
                  <th>Deposit each</th>
                </tr>
              </thead>
              <tbody>
                {invoice.items.map((i, n) => (
                  <tr key={n}>
                    <td>{i.description}</td>
                    <td>{i.quantity}</td>
                    <td>{cedis(i.price)}</td>
                    <td>{cedis(i.deposit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              Goods: {cedis(invoice.goods)}
              <br />
              Refundable deposits: {cedis(invoice.deposit)}
              <br />
              <strong>Total: {cedis(invoice.total)}</strong>
            </p>
            {invoice.status === 'pending_payment' && (
              <p>
                <strong>Please take this invoice to Accounts to pay.</strong>
              </p>
            )}
            {['paid', 'credit_approved'].includes(invoice.status) && (
              <p className="warning">
                {invoice.fulfilment === 'delivery'
                  ? 'Ready: an admin releases delivery orders.'
                  : 'Ready: a sales person releases this order at the sales desk.'}
              </p>
            )}
            <div className="row">
              <button onClick={() => print()}>Print or save as PDF</button>
              {['paid', 'credit_approved'].includes(invoice.status) &&
                (role === 'super_admin' ||
                  (invoice.fulfilment === 'delivery' ? role === 'admin' : role === 'sales')) && (
                  <button
                    disabled={busy}
                    onClick={async () =>
                      (await confirm('Have the goods been handed over?')) &&
                      send(`/orders/${invoice.id}/release`, {}, 'Goods released and stock updated.')
                    }
                  >
                    Release goods
                  </button>
                )}
              {canApprove && invoice.status === 'awaiting_approval' && (
                <button
                  disabled={busy}
                  onClick={async () =>
                    (await confirm('Approve this credit order?')) &&
                    send(`/orders/${invoice.id}/approve`, {}, 'Credit approved.')
                  }
                >
                  Approve credit
                </button>
              )}
              {(['pending_payment', 'awaiting_approval', 'credit_approved'].includes(invoice.status) ||
                (invoice.opening && canApprove && invoice.status !== 'cancelled')) && (
                <button
                  disabled={busy}
                  onClick={async () => {
                    const reason = await prompt('Why is this order being cancelled?');
                    if (reason) void send(`/orders/${invoice.id}/cancel`, { reason }, 'Order cancelled.');
                  }}
                >
                  Cancel order
                </button>
              )}
              <button onClick={() => setInvoice(undefined)}>Close</button>
            </div>
          </div>
        </Modal>
      )}

      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Customer</th>
              <th>Total</th>
              <th>Type</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((o) => (
              <tr key={o.id}>
                <td>{o.invoice}</td>
                <td>{o.customer}</td>
                <td>{cedis(o.total)}</td>
                <td>{o.paymentType}</td>
                <td>
                  <span className="badge">{label(o.status)}</span>
                </td>
                <td>
                  <button
                    onClick={() => {
                      setInvoice(o);
                      setItems(undefined);
                    }}
                  >
                    Open
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
