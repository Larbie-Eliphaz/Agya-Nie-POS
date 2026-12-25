import { useEffect, useState } from 'react';
import { api } from './api';

const places = [
  ['local', 'This computer'],
  ['pendrive', 'Pendrive'],
  ['cloud', 'Cloud'],
];
const old = (at) => !at || Date.now() - Date.parse(at) > 24 * 3_600_000;

export function Backups() {
  const [state, setState] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => void api('/backups').then(setState, (e) => setMessage(e.message)), []);

  async function run() {
    setBusy(true);
    setMessage('Backing up…');
    try {
      setState(await api('/backups', {}));
      setMessage('Finished. Check each result below.');
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>Backups</h1>
      <div className="row">
        <button className="primary" disabled={busy} onClick={run}>
          Back up now
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      <div className="tiles">
        {places.map(([key, name]) => (
          <div className="tile" key={key}>
            <h3>{name}</h3>
            <span
              className={`badge ${
                key === 'cloud' && !state.cloud
                  ? 'Inactive'
                  : old(state[key]?.at) || state[key]?.error
                    ? 'Locked'
                    : ''
              }`}
            >
              {key === 'cloud' && !state.cloud
                ? 'Not set up yet'
                : state[key]?.error
                  ? 'Problem'
                  : old(state[key]?.at)
                    ? 'Out of date'
                    : 'OK'}
            </span>
            <small>
              Last success: {state[key]?.at ? new Date(state[key].at).toLocaleString('en-GB') : 'never'}
            </small>
            {state[key]?.error && <small>{state[key].error}</small>}
          </div>
        ))}
      </div>
    </section>
  );
}
