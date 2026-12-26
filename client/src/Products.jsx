import { Modal } from './Modal';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { notify as setMessage, confirm } from './ui';

const cedis = (value) => `GH₵ ${Number(value).toFixed(2)}`;
const status = (p) => (p.stock === 0 ? 'Out' : p.stock <= p.reorderLevel ? 'Low' : 'OK');
const unitFields = [
  ['name', 'Unit name', 'text'],
  ['retail', 'Retail price', 'number'],
  ['wholesale', 'Wholesale price', 'number'],
  ['deposit', 'Deposit', 'number'],
];

const hints = {
  name: 'Drink name without the size',
  size: 'How much one holds, e.g. 300ml',
  category: 'Group, e.g. Soft drink or Water',
  reorderLevel: 'Shows "Low" at this many bottles or fewer',
  bulkBottles: 'Leave empty if not sold by pack, crate or box',
  'single.name': 'What one item is called: Bottle or Can',
  'single.retail': 'Price of one for walk-in customers (GH₵)',
  'single.wholesale': 'Price of one for wholesale customers (GH₵)',
  'single.deposit': 'Refundable for the empty; 0 if not returned',
  'bulk.name': 'Choose one: this drink sells in packs, crates or boxes',
  'bulk.retail': 'Price of the whole pack or crate, retail (GH₵)',
  'bulk.wholesale': 'Price of the whole pack or crate, wholesale (GH₵)',
  'bulk.deposit': 'Refundable for the crate and its bottles together',
};

export function Products({ canEdit, canSeeHistory }) {
  const [list, setList] = useState([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState();
  const [history, setHistory] = useState([]);

  const fail = useCallback((e) => setMessage(e.message), []);
  const load = useCallback(() => api('/products').then(setList, fail), [fail]);
  useEffect(() => void load(), [load]);

  function open(p) {
    setSelected(p);
    setHistory([]);
    setMessage('');
    if (p.id && canSeeHistory) api(`/products/${p.id}/history`).then(setHistory, fail);
  }

  async function send(path, body, done) {
    try {
      await api(path, body);
      setSelected(undefined);
      setMessage(done);
      await load();
    } catch (e) {
      fail(e);
    }
  }

  function save(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    const unit = (kind, bottles) => ({
      bottles,
      ...Object.fromEntries(unitFields.map(([key]) => [key, f[`${kind}.${key}`]])),
    });
    const body = {
      name: f.name,
      size: f.size,
      category: f.category,
      reorderLevel: f.reorderLevel,
      single: unit('single', 1),
      bulk: f.bulkBottles ? unit('bulk', f.bulkBottles) : null,
    };
    void send(selected.id ? `/products/${selected.id}` : '/products', body, 'Product saved.');
  }

  async function moveStock(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    const perBulk = selected.units.bulk?.bottles ?? 0;
    const quantity = Number(f.packs || 0) * perBulk + Number(f.loose || 0);
    if (!(await confirm(`Record "${f.reason}" of ${quantity} bottles?`))) return;
    const body = { reason: f.reason, quantity, expiryDate: f.expiryDate, note: f.note };
    void send(`/products/${selected.id}/stock`, body, 'Stock updated.');
  }

  const input = (name, label, value, type = 'text', required = true) => (
    <label>
      {label}
      <input
        name={name}
        type={type}
        min="0"
        step={type === 'number' ? '0.01' : undefined}
        defaultValue={value}
        required={required}
      />
      {hints[name] && <small>{hints[name]}</small>}
    </label>
  );
  const units = selected?.units ?? {};
  const shown = list.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <section>
      <h1>Products and stock</h1>
      <div className="row">
        <input
          aria-label="Search products"
          placeholder="Search name or category"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {canEdit && (
          <button className="primary" onClick={() => open({})}>
            Add product
          </button>
        )}
      </div>

      {selected && (
        <Modal onClose={() => setSelected(undefined)}>
          {selected && canEdit && (
            <form className="panel" key={selected.id ?? 'new'} onSubmit={save}>
              <h2>{selected.id ? `${selected.name} ${selected.size}` : 'New product'}</h2>
              {input('name', 'Name', selected.name)}
              {input('size', 'Size (e.g. 300ml)', selected.size, 'text', false)}
              {input('category', 'Category', selected.category)}
              {input('reorderLevel', 'Low-stock level (bottles)', selected.reorderLevel ?? 0, 'number')}
              <h3>Single bottle or can</h3>
              {unitFields.map(([key, label, type]) => (
                <div key={key}>
                  {input(
                    `single.${key}`,
                    label,
                    units.single?.[key] ?? { name: 'Bottle', deposit: 0 }[key],
                    type,
                  )}
                </div>
              ))}
              <h3>Pack, crate or box (leave the number empty if none)</h3>
              <label>
                Bottles inside
                <input name="bulkBottles" type="number" min="2" defaultValue={units.bulk?.bottles} />
                <small>{hints.bulkBottles}</small>
              </label>
              <label>
                Pack, crate or box
                <select name="bulk.name" defaultValue={units.bulk?.name ?? 'Crate'}>
                  <option>Crate</option>
                  <option>Pack</option>
                  <option>Box</option>
                </select>
                <small>{hints['bulk.name']}</small>
              </label>
              {unitFields.slice(1).map(([key, label, type]) => (
                <div key={key}>
                  {input(
                    `bulk.${key}`,
                    label,
                    units.bulk?.[key] ?? { name: 'Crate', deposit: 0, retail: 0, wholesale: 0 }[key],
                    type,
                  )}
                </div>
              ))}
              <div className="row">
                <button>Save product</button>
                <button type="button" onClick={() => setSelected(undefined)}>
                  Close
                </button>
              </div>
            </form>
          )}

          {selected?.id && canEdit && (
            <form className="panel" key={`stock-${selected.id}`} onSubmit={moveStock}>
              <h2>Change stock ({selected.stock} bottles now)</h2>
              <label>
                Reason
                <select name="reason">
                  <option value="received">Received</option>
                  <option value="returned">Returned by customer</option>
                  <option value="damaged">Damaged</option>
                  <option value="expired">Expired</option>
                  <option value="count">Stock count (enter the total counted)</option>
                </select>
              </label>
              {units.bulk &&
                input(
                  'packs',
                  units.bulk.name === 'Box' ? 'Boxes' : `${units.bulk.name}s`,
                  '',
                  'number',
                  false,
                )}
              <label>
                Loose bottles
                <input name="loose" type="number" min="0" />
              </label>
              {input('expiryDate', 'Expiry date', '', 'date', false)}
              {input('note', 'Note', '', 'text', false)}
              <div className="row">
                <button>Record</button>
              </div>
            </form>
          )}

          {history.length > 0 && (
            <div className="panel">
              <h3>Stock history</h3>
              {history.map((h) => (
                <small key={h.id}>
                  {new Date(h.at).toLocaleString('en-GB')}: {h.reason} {h.quantity > 0 ? '+' : ''}
                  {h.quantity} by {h.by ?? 'Unknown'} {h.expiry && `(expires ${h.expiry})`} {h.note}
                </small>
              ))}
            </div>
          )}
        </Modal>
      )}

      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>Category</th>
              <th>Retail / wholesale</th>
              <th>Stock</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id}>
                <td>
                  {p.name} {p.size}
                </td>
                <td>{p.category}</td>
                <td>
                  {Object.values(p.units).map((u) => (
                    <div key={u.name}>
                      {u.name}: {cedis(u.retail)} / {cedis(u.wholesale)}
                    </div>
                  ))}
                </td>
                <td>{p.stock} bottles</td>
                <td>
                  <span className={`badge ${status(p)}`}>{status(p)}</span>
                </td>
                <td>{(canEdit || canSeeHistory) && <button onClick={() => open(p)}>Manage</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
