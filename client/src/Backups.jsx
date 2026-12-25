import { useEffect, useState } from 'react';
import { api } from './api';
import { notify } from './ui';
import { Icon } from './icons';

const places = [
  ['local', 'This computer', 'A copy kept on the server PC', 'home'],
  ['pendrive', 'Pendrive', 'A copy you can take away from the shop', 'backups'],
  ['cloud', 'Cloud', 'An online copy, sent when there is internet', 'products'],
];
const old = (at) => !at || Date.now() - Date.parse(at) > 24 * 3_600_000;
function health(key, state) {
  if (key === 'cloud' && !state.cloud) return ['Inactive', 'Not set up yet'];
  if (state[key]?.error) return ['Locked', 'Problem'];
  return old(state[key]?.at) ? ['Low', 'Out of date'] : ['', 'Up to date'];
}

export function Backups() {
  const [state, setState] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => void api('/backups').then(setState, (e) => notify(e.message)), []);

  async function run() {
    setBusy(true);
    try {
      setState(await api('/backups', {}));
      notify('Backup finished. Check each result below.');
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>Backups</h1>
      <p className="muted">The shop’s data is backed up automatically while the server is running.</p>
      <div className="row">
        <button className="primary" disabled={busy} onClick={run}>
          Back up now
        </button>
      </div>
      <div className="backup-list">
        {places.map(([key, name, about, icon]) => {
          const [style, text] = health(key, state);
          return (
            <article className="backup" key={key}>
              <header>
                <Icon name={icon} size={28} />
                <div>
                  <h3>{name}</h3>
                  <small>{about}</small>
                </div>
                <span className={`badge ${style}`}>{text}</span>
              </header>
              <p>
                Last success:{' '}
                <strong>{state[key]?.at ? new Date(state[key].at).toLocaleString('en-GB') : 'never'}</strong>
              </p>
              {state[key]?.error && <p className="problem">{state[key].error}</p>}
            </article>
          );
        })}
      </div>
    </section>
  );
}
