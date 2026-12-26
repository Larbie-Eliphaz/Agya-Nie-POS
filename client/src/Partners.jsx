import { Modal } from './Modal';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { notify as setMessage } from './ui';

// [column, label, hint, input type or options]
const customerFields = [
  ['name', 'Customer or business name', 'Who is buying'],
  ['phone', 'Phone number', 'Digits only, e.g. 0241234567'],
  ['address', 'Address', 'Where to deliver'],
];
const creditFields = [
  [
    'price_type',
    'Price type',
    'Which price they pay',
    [
      ['retail', 'Retail'],
      ['wholesale', 'Wholesale'],
    ],
  ],
  ['credit_limit', 'Credit limit (GH₵)', 'Most they may owe; 0 means no credit', 'number'],
  [
    'credit_days',
    'Days to pay',
    'Time allowed before a debt is overdue',
    [
      [0, 'Cash only'],
      [7, '7 days'],
      [14, '14 days'],
      [21, '21 days'],
      [28, '28 days'],
    ],
  ],
];
const supplierFields = [
  ['name', 'Supplier company', 'Who the shop buys from'],
  ['contact_person', 'Contact person', 'Who to call there'],
  ['phone', 'Phone number', 'Digits only'],
  ['address', 'Address', 'Office or warehouse'],
];

export function Partners({ kind, role, initial = {} }) {
  const isAdmin = role === 'admin' || role === 'super_admin';
  const isCustomer = kind === 'customers';
  const fields = !isCustomer
    ? supplierFields
    : isAdmin
      ? [...customerFields, ...creditFields]
      : customerFields;
  const title = isCustomer ? 'Customers' : 'Suppliers';
  const [list, setList] = useState([]);
  const [query, setQuery] = useState(initial.query ?? '');
  const [selected, setSelected] = useState(initial.fresh ? {} : undefined);

  const load = useCallback(() => api(`/${kind}`).then(setList, (e) => setMessage(e.message)), [kind]);
  useEffect(() => void load(), [load]);

  async function save(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    if (!isCustomer || isAdmin) body.is_active = body.is_active !== 'false';
    try {
      await api(selected.id ? `/${kind}/${selected.id}` : `/${kind}`, body);
      setSelected(undefined);
      setMessage('Saved.');
      await load();
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function createLogin(e) {
    e.preventDefault();
    try {
      await api(`/customers/${selected.id}/login`, Object.fromEntries(new FormData(e.currentTarget)));
      setSelected(undefined);
      setMessage('Login created.');
    } catch (err) {
      setMessage(err.message);
    }
  }

  const shown = list.filter((r) => `${r.name} ${r.phone}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <section>
      <h1>{title}</h1>
      <div className="row">
        <input
          aria-label={`Search ${kind}`}
          placeholder="Search name or phone"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="primary" onClick={() => setSelected({})}>
          Add
        </button>
      </div>
      {selected && (
        <Modal onClose={() => setSelected(undefined)}>
          {selected && (
            <form className="panel" key={selected.id ?? 'new'} onSubmit={save}>
              <h2>{selected.id ? selected.name : `New ${kind.slice(0, -1)}`}</h2>
              {fields.map(([column, label, hint, type = 'text']) => (
                <label key={column}>
                  {label}
                  {Array.isArray(type) ? (
                    <select name={column} defaultValue={selected[column] ?? type[0][0]}>
                      {type.map(([value, text]) => (
                        <option key={value} value={value}>
                          {text}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      name={column}
                      type={type}
                      min="0"
                      step="0.01"
                      defaultValue={selected[column] ?? (type === 'number' ? 0 : '')}
                      required={column === 'name' || column === 'phone'}
                    />
                  )}
                  <small>{hint}</small>
                </label>
              ))}
              {(!isCustomer || isAdmin) && (
                <label>
                  Status
                  <select name="is_active" defaultValue={String(selected.is_active ?? true)}>
                    <option value="true">Active</option>
                    <option value="false">Inactive</option>
                  </select>
                  <small>Inactive records are kept, not deleted</small>
                </label>
              )}
              <div className="row">
                <button>Save</button>
                <button type="button" onClick={() => setSelected(undefined)}>
                  Close
                </button>
              </div>
            </form>
          )}
          {isCustomer && isAdmin && selected?.id && (
            <form className="panel" key={`login-${selected.id}`} onSubmit={createLogin}>
              <h2>Customer login</h2>
              <label>
                Username
                <input name="username" required pattern="[A-Za-z0-9._]{3,30}" />
              </label>
              <label>
                Temporary password
                <input name="password" type="password" required minLength={10} />
                <small>They change it at first login</small>
              </label>
              <div className="row">
                <button>Create login</button>
              </div>
            </form>
          )}
        </Modal>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Phone</th>
              <th>{isCustomer ? 'Price type' : 'Contact person'}</th>
              {isCustomer && <th>Credit</th>}
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td>{r.phone}</td>
                <td>{isCustomer ? r.price_type : r.contact_person}</td>
                {isCustomer && (
                  <td>{r.credit_days ? `GH₵ ${r.credit_limit}, ${r.credit_days} days` : 'Cash only'}</td>
                )}
                <td>
                  <span className={`badge ${r.is_active ? '' : 'Inactive'}`}>
                    {r.is_active ? 'Active' : 'Inactive'}
                  </span>
                </td>
                <td>
                  <button onClick={() => setSelected(r)}>Edit</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
