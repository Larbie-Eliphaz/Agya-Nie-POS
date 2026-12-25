import { useEffect, useState } from 'react';
import { api } from './api';

const ready = (o) => ['paid', 'credit_approved'].includes(o.status);
const lists = {
  sales: ['Ready to hand over', 'orders', (o) => ready(o) && o.fulfilment === 'pickup'],
  accounts: ['Waiting for payment', 'payments', (o) => o.status === 'pending_payment'],
  admin: [
    'Needs your action',
    'orders',
    (o) => o.status === 'awaiting_approval' || (ready(o) && o.fulfilment === 'delivery'),
  ],
};

// The work waiting for this person, so nobody has to go looking for it.
export function ToDo({ role, go }) {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    const load = () => {
      if (role === 'distributor')
        api('/deliveries', undefined, { quiet: true }).then(
          (all) => setRows(all.filter((d) => d.status === 'assigned')),
          () => {},
        );
      else
        api('/orders', undefined, { quiet: true }).then(
          (all) => setRows(all.filter(lists[role][2])),
          () => {},
        );
    };
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [role]);

  const [title, page] = role === 'distributor' ? ['Your next deliveries', 'deliveries'] : lists[role];
  return (
    <div className="tile todo">
      <h3>
        {title} <span className="badge">{rows.length}</span>
      </h3>
      {rows.length === 0 && <small>Nothing is waiting.</small>}
      {rows.slice(0, 6).map((r) => (
        <button className="item" key={r.id} onClick={() => go(page, { query: r.invoice })}>
          <span>
            {r.invoice} <small>{r.customer}</small>
          </span>
          <small>{role === 'distributor' ? r.address : r.status.replace(/_/g, ' ')}</small>
        </button>
      ))}
    </div>
  );
}
