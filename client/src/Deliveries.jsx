import { Modal } from './Modal';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { notify as setMessage } from './ui';

export function Deliveries({ canAssign }) {
  const [list, setList] = useState([]);
  const [waiting, setWaiting] = useState({ orders: [], distributors: [] });
  const [selected, setSelected] = useState();
  const [note, setNote] = useState();

  const fail = useCallback((e) => setMessage(e.message), []);
  const load = useCallback(() => {
    api('/deliveries').then(setList, fail);
    if (canAssign) api('/deliveries/unassigned').then(setWaiting, fail);
  }, [canAssign, fail]);
  useEffect(load, [load]);

  async function send(path, body, done) {
    try {
      await api(path, body);
      setSelected(undefined);
      setMessage(done);
      load();
    } catch (e) {
      fail(e);
    }
  }

  function assign(e, orderId) {
    e.preventDefault();
    const { distributorId } = Object.fromEntries(new FormData(e.currentTarget));
    void send('/deliveries', { orderId, distributorId }, 'Goods released to the distributor.');
  }

  function complete(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    body.delivered = e.nativeEvent.submitter.value === 'yes';
    void send(`/deliveries/${selected.id}/complete`, body, 'Delivery updated.');
  }

  return (
    <section>
      <h1>Deliveries</h1>
      {canAssign &&
        waiting.orders.map((o) => (
          <form className="row" key={o.id} onSubmit={(e) => assign(e, o.id)}>
            <span>
              <strong>{o.invoice}</strong> {o.customer}, {o.address}
            </span>
            <select name="distributorId" required defaultValue="" aria-label={`Distributor for ${o.invoice}`}>
              <option value="" disabled>
                Choose distributor
              </option>
              {waiting.distributors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <button>Release and assign</button>
          </form>
        ))}

      {selected && (
        <Modal onClose={() => setSelected(undefined)}>
          <form className="panel" key={selected.id} onSubmit={complete}>
            <h2>Result for {selected.invoice}</h2>
            <label>
              Received by
              <input name="receivedBy" />
              <small>Name of the person who signed</small>
            </label>
            <label>
              Empty bottles collected
              <input name="bottles" type="number" min="0" defaultValue="0" />
            </label>
            <label>
              Empty crates collected
              <input name="crates" type="number" min="0" defaultValue="0" />
            </label>
            <label>
              Note
              <input name="note" />
              <small>Required if delivery failed</small>
            </label>
            <div className="row">
              <button value="yes">Delivered</button>
              <button value="no">Delivery failed</button>
              <button type="button" onClick={() => setSelected(undefined)}>
                Close
              </button>
            </div>
          </form>
        </Modal>
      )}

      {note && (
        <Modal onClose={() => setNote(undefined)}>
          <div className="invoice">
            <h2>Agya nie: delivery note</h2>
            <p>
              Invoice {note.invoice}
              <br />
              Customer: {note.customer} {note.phone}
              <br />
              Address: {note.address}
              <br />
              Distributor: {note.distributor}
            </p>
            <ul>
              {note.items.map((i, n) => (
                <li key={n}>{i}</li>
              ))}
            </ul>
            <p>Empty bottles returned: ______ &nbsp; Empty crates returned: ______</p>
            <p>Received by: ____________________ &nbsp; Signature: ____________________</p>
            <div className="row">
              <button onClick={() => print()}>Print or save as PDF</button>
              <button onClick={() => setNote(undefined)}>Close</button>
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
              <th>Distributor</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {list.map((d) => (
              <tr key={d.id}>
                <td>{d.invoice}</td>
                <td>
                  {d.customer}
                  <div className="muted">{d.address}</div>
                </td>
                <td>{d.distributor}</td>
                <td>
                  <span className="badge">
                    {d.status !== 'assigned'
                      ? d.status
                      : d.orderStatus === 'released'
                        ? 'out for delivery'
                        : 'not released'}
                  </span>{' '}
                  {d.status === 'failed' && d.note}
                </td>
                <td>
                  <button onClick={() => setNote(d)}>Delivery note</button>
                  {canAssign && d.status === 'assigned' && d.orderStatus !== 'released' && (
                    <button onClick={() => send(`/orders/${d.orderId}/release`, {}, 'Goods released.')}>
                      Release goods
                    </button>
                  )}
                  {d.status === 'assigned' && d.orderStatus === 'released' && (
                    <button onClick={() => setSelected(d)}>Update</button>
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
