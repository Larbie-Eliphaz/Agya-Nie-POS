import { Modal } from './Modal';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { notify as setMessage, confirm } from './ui';

const today = () => new Date().toISOString().slice(0, 10);
const blank = () => ({
  key: crypto.randomUUID(),
  productId: '',
  kind: 'bulk',
  quantity: '',
  unitCost: '',
  expiryDate: '',
});

export function Purchases() {
  const [list, setList] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [items, setItems] = useState();
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api('/purchases').then(setList, (e) => setMessage(e.message)), []);
  useEffect(() => {
    load();
    api('/suppliers').then(setSuppliers, (e) => setMessage(e.message));
    api('/products').then(setProducts, (e) => setMessage(e.message));
  }, [load]);

  const change = (key, patch) =>
    setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const total = (items ?? []).reduce((sum, r) => sum + Number(r.quantity) * Number(r.unitCost), 0);

  async function save(e) {
    e.preventDefault();
    const body = { ...Object.fromEntries(new FormData(e.currentTarget)), items };
    if (!(await confirm(`Record this purchase of GH₵ ${total.toFixed(2)} as paid?`))) return;
    setBusy(true);
    try {
      await api('/purchases', body);
      setItems(undefined);
      setMessage('Purchase saved and stock updated.');
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>Purchases</h1>
      <div className="row">
        <button
          className="primary"
          onClick={() => {
            setItems([blank()]);
            setMessage('');
          }}
        >
          New purchase
        </button>
      </div>
      {items && (
        <Modal onClose={() => setItems(undefined)}>
          <form className="panel" onSubmit={save}>
            <h2>Goods received</h2>
            <label>
              Supplier
              <select name="supplierId" required defaultValue="">
                <option value="" disabled>
                  Choose
                </option>
                {suppliers
                  .filter((s) => s.is_active)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
              <small>Add new ones under Suppliers</small>
            </label>
            <label>
              Date received
              <input name="date" type="date" required defaultValue={today()} />
            </label>
            <label>
              Invoice number
              <input name="invoiceRef" />
              <small>From the supplier’s paper invoice</small>
            </label>
            <label>
              Paid by
              <select name="method">
                <option value="cash">Cash</option>
                <option value="mobile_money">Mobile money</option>
                <option value="bank">Bank transfer</option>
                <option value="cheque">Cheque</option>
              </select>
              <small>Supplier credit will be added later</small>
            </label>
            <label>
              Payment reference
              <input name="reference" />
              <small>Required unless paid in cash</small>
            </label>
            {items.map((r) => {
              const units = products.find((p) => p.id === r.productId)?.units ?? {};
              return (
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
                          {p.name} {p.size}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Unit
                    <select value={r.kind} onChange={(e) => change(r.key, { kind: e.target.value })}>
                      {Object.entries(units).map(([kind, u]) => (
                        <option key={kind} value={kind}>
                          {u.name}
                        </option>
                      ))}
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
                  <label>
                    Cost per unit
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={r.unitCost}
                      onChange={(e) => change(r.key, { unitCost: e.target.value })}
                    />
                  </label>
                  <label>
                    Expiry date
                    <input
                      type="date"
                      value={r.expiryDate}
                      onChange={(e) => change(r.key, { expiryDate: e.target.value })}
                    />
                  </label>
                  {items.length > 1 && (
                    <button type="button" onClick={() => setItems(items.filter((x) => x.key !== r.key))}>
                      Remove
                    </button>
                  )}
                </div>
              );
            })}
            <div className="row">
              <button type="button" onClick={() => setItems([...items, blank()])}>
                Add another product
              </button>
              <strong>Total: GH₵ {total.toFixed(2)}</strong>
            </div>
            <div className="row">
              <button disabled={busy}>Save purchase</button>
              <button type="button" onClick={() => setItems(undefined)}>
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Supplier</th>
              <th>Items</th>
              <th>Total</th>
              <th>Paid by</th>
              <th>Recorded by</th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id}>
                <td>{p.date}</td>
                <td>
                  {p.supplier} {p.invoiceRef && `(${p.invoiceRef})`}
                </td>
                <td>
                  {p.items?.map((text, i) => (
                    <div key={i}>{text}</div>
                  ))}
                </td>
                <td>GH₵ {p.total}</td>
                <td>{p.method.replace('_', ' ')}</td>
                <td>{p.by}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
