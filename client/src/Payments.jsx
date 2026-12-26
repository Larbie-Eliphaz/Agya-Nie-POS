import { Modal } from './Modal';
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from './api';
import { notify as setMessage, confirm } from './ui';

const cedis = (value) => `GH₵ ${Number(value).toFixed(2)}`;
const label = (value) => value.replace(/_/g, ' ');

export function Payments({ role }) {
  const canReceive = role === 'accounts' || role === 'super_admin';
  const canApprove = role === 'admin' || role === 'super_admin';
  const [orders, setOrders] = useState([]);
  const [list, setList] = useState([]);
  const [order, setOrder] = useState();
  const [qr, setQr] = useState();
  const [receipt, setReceipt] = useState();
  const [busy, setBusy] = useState(false);

  const fail = useCallback((e) => setMessage(e.message), []);
  const load = useCallback(() => {
    api('/orders').then(setOrders, fail);
    api('/payments').then(setList, fail);
  }, [fail]);
  useEffect(load, [load]);

  // Opens the receipt as soon as a payment is confirmed, ready to print.
  const [newId, setNewId] = useState();
  useEffect(() => {
    const made = list.find((p) => p.id === newId && p.status === 'confirmed');
    if (made) {
      setReceipt(made);
      setNewId(undefined);
    }
  }, [list, newId]);

  async function showQr(id, url) {
    setQr({ id, url, image: await QRCode.toDataURL(url, { width: 260 }) });
  }

  // While a QR code is on screen, ask the server every few seconds whether it has been paid.
  useEffect(() => {
    if (!qr) return;
    const timer = setInterval(() => {
      api(`/payments/${qr.id}/check`, {}, { quiet: true }).then((result) => {
        if (result.status !== 'confirmed') return;
        setNewId(qr.id);
        setQr(undefined);
        setMessage('Payment confirmed.');
        load();
      }, fail);
    }, 5000);
    return () => clearInterval(timer);
  }, [qr, load, fail]);

  async function act(path, body = {}) {
    setBusy(true);
    setMessage('');
    try {
      const result = await api(path, body);
      if (result.url) await showQr(result.id, result.url);
      if (result.id) setNewId(result.id);
      if (result.status) setMessage(`Paystack status: ${label(result.status)}`);
      setOrder(undefined);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
      load();
    }
  }

  async function pay(e) {
    e.preventDefault();
    const body = { ...Object.fromEntries(new FormData(e.currentTarget)), orderId: order.id };
    if (await confirm(`Record ${cedis(body.amount)} by ${label(body.method)}?`)) void act('/payments', body);
  }

  const owing = orders.filter(
    (o) => !['cancelled', 'awaiting_approval'].includes(o.status) && Number(o.total) > Number(o.paid),
  );
  return (
    <section>
      <h1>Payments</h1>
      {qr && (
        <Modal onClose={() => setQr(undefined)}>
          <div className="invoice">
            <h2>Scan to pay</h2>
            <img src={qr.image} alt="Paystack payment QR code" />
            <p>
              <a href={qr.url} target="_blank" rel="noreferrer">
                {qr.url}
              </a>
            </p>
            <p className="muted">Send this link to a customer who is not in the shop.</p>
            <button onClick={() => setQr(undefined)}>Close</button>
          </div>
        </Modal>
      )}
      {receipt && (
        <Modal onClose={() => setReceipt(undefined)}>
          <div className="invoice">
            <h2>Agya nie</h2>
            <p>
              Receipt {receipt.receipt} for invoice {receipt.invoice}
              <br />
              {new Date(receipt.at).toLocaleString('en-GB')}
              <br />
              Received from: {receipt.payer}
              <br />
              Received by: {receipt.by}
              <br />
              Method: {label(receipt.method)} into {receipt.account}
              <br />
              {receipt.reference && (
                <>
                  Reference: {receipt.reference}
                  <br />
                </>
              )}
              <strong>Amount: {cedis(receipt.amount)}</strong>
              <br />
              Invoice balance now: {cedis(receipt.balance)}
            </p>
            <ul>
              {receipt.items?.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
            <p>
              <strong>
                {Number(receipt.balance) > 0
                  ? 'Not yet paid in full.'
                  : receipt.fulfilment === 'delivery'
                    ? 'Paid in full. Your goods will be delivered.'
                    : 'Paid in full. Show this receipt at the sales desk to collect your goods.'}
              </strong>
            </p>
            <div className="row">
              <button onClick={() => print()}>Print or save as PDF</button>
              <button onClick={() => setReceipt(undefined)}>Close</button>
            </div>
          </div>
        </Modal>
      )}
      {order && (
        <Modal onClose={() => setOrder(undefined)}>
          <form className="panel" key={order.id} onSubmit={pay}>
            <h2>
              {order.invoice}: {order.customer}
            </h2>
            <label>
              Amount (GH₵)
              <input
                name="amount"
                type="number"
                min="0.01"
                step="0.01"
                required
                defaultValue={(order.total - order.paid).toFixed(2)}
              />
              <small>Less than the balance records a part payment</small>
            </label>
            <label>
              Method
              <select name="method">
                <option value="cash">Cash</option>
                <option value="paystack">Paystack (QR code)</option>
                <option value="mobile_money">Mobile money, manual</option>
                <option value="bank">Bank transfer, manual</option>
                <option value="cheque">Cheque, manual</option>
              </select>
              <small>Manual entries need admin approval</small>
            </label>
            <label>
              Paid by
              <input name="payer" required defaultValue={order.customer} />
            </label>
            <label>
              Reference
              <input name="reference" />
              <small>For manual entries only</small>
            </label>
            <div className="row">
              <button disabled={busy}>Record payment</button>
              <button type="button" onClick={() => setOrder(undefined)}>
                Close
              </button>
            </div>
          </form>
        </Modal>
      )}
      {canReceive && (
        <>
          <h2>Awaiting payment</h2>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Customer</th>
                  <th>Balance</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {owing.map((o) => (
                  <tr key={o.id}>
                    <td>{o.invoice}</td>
                    <td>{o.customer}</td>
                    <td>{cedis(o.total - o.paid)}</td>
                    <td>
                      <button onClick={() => setOrder(o)}>Receive</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <h2>Recent payments</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Invoice</th>
              <th>Amount</th>
              <th>Method</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id}>
                <td>{p.receipt}</td>
                <td>{p.invoice}</td>
                <td>{cedis(p.amount)}</td>
                <td>{label(p.method)}</td>
                <td>
                  <span className="badge">{label(p.status)}</span>
                </td>
                <td>
                  {p.status === 'confirmed' && <button onClick={() => setReceipt(p)}>Receipt</button>}
                  {canReceive && p.method === 'paystack' && p.status !== 'confirmed' && (
                    <>
                      {p.url && <button onClick={() => showQr(p.id, p.url)}>QR</button>}
                      <button disabled={busy} onClick={() => act(`/payments/${p.id}/check`)}>
                        Check
                      </button>
                    </>
                  )}
                  {canApprove && p.status === 'awaiting_approval' && (
                    <button
                      disabled={busy}
                      onClick={async () =>
                        (await confirm(`Is ${cedis(p.amount)} (${p.reference}) in the shop account?`)) &&
                        act(`/payments/${p.id}/approve`)
                      }
                    >
                      Approve
                    </button>
                  )}
                  {canReceive && ['pending', 'awaiting_approval'].includes(p.status) && (
                    <button
                      disabled={busy}
                      onClick={async () =>
                        (await confirm('Cancel this payment entry?')) && act(`/payments/${p.id}/cancel`)
                      }
                    >
                      Cancel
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
