import { Modal } from './Modal';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { notify as setMessage, confirm, prompt } from './ui';

const label = (value) => value.replace(/[_-]/g, ' ');

export function Users() {
  const [data, setData] = useState();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState();
  const [history, setHistory] = useState([]);

  const load = useCallback(
    () => api(`/users?q=${encodeURIComponent(query)}`).then(setData, (e) => setMessage(e.message)),
    [query],
  );
  useEffect(() => void load(), [load]);

  function open(person) {
    setSelected(person);
    setHistory([]);
    setMessage('');
    if (person !== 'new') api(`/users/${person.id}/activity`).then(setHistory, (e) => setMessage(e.message));
  }

  async function send(path, body, done) {
    try {
      await api(path, body);
      setSelected(undefined);
      setMessage(done);
      await load();
    } catch (e) {
      setMessage(e.message);
    }
  }

  function save(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    if (selected === 'new') void send('/users', body, 'User added.');
    else void send(`/users/${selected.id}/profile`, body, 'Changes saved.');
  }

  async function act(action) {
    const person = selected;
    let body = {};
    if (action === 'reset-password') {
      const password = await prompt(`Temporary password for ${person.fullName} (10+ characters)`, 'password');
      if (!password) return;
      body = { password };
    } else if (!(await confirm(`${label(action)} ${person.fullName}?`))) return;
    void send(`/users/${person.id}/${action}`, body, 'Done.');
  }

  const person = selected === 'new' ? undefined : selected;
  return (
    <section>
      <h1>Users</h1>
      <div className="row">
        <input
          aria-label="Search users"
          placeholder="Search name or username"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="primary" onClick={() => open('new')}>
          Add user
        </button>
      </div>
      {selected && data && (
        <Modal onClose={() => setSelected(undefined)}>
          <form className="panel" key={person?.id ?? 'new'} onSubmit={save}>
            <h2>{person ? `${person.fullName} (${person.username})` : 'New user'}</h2>
            {!person && (
              <label>
                Username
                <input name="username" required pattern="[A-Za-z0-9._]{3,30}" />
              </label>
            )}
            {!person && (
              <label>
                Temporary password
                <input name="password" type="password" required minLength={10} />
              </label>
            )}
            <label>
              Full name
              <input name="fullName" required defaultValue={person?.fullName} />
            </label>
            <label>
              Role
              <select name="role" defaultValue={person?.role ?? 'sales'}>
                {data.roles.map((r) => (
                  <option key={r} value={r}>
                    {label(r)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Phone
              <input name="phone" defaultValue={person?.phone} />
            </label>
            <label>
              Address
              <input name="address" defaultValue={person?.address} />
            </label>
            <label>
              Employment date
              <input name="employedOn" type="date" defaultValue={person?.employedOn} />
            </label>
            <div className="row">
              <button>Save</button>
              <button type="button" onClick={() => setSelected(undefined)}>
                Close
              </button>
              {person && person.id !== data.me && (
                <>
                  <button type="button" onClick={() => act('reset-password')}>
                    Reset password
                  </button>
                  <button type="button" onClick={() => act(person.active ? 'deactivate' : 'activate')}>
                    {person.active ? 'Deactivate' : 'Activate'}
                  </button>
                  {person.locked && (
                    <button type="button" onClick={() => act('unlock')}>
                      Unlock
                    </button>
                  )}
                </>
              )}
            </div>
            {history.length > 0 && <h3>Activity</h3>}
            {history.map((h) => (
              <small key={h.id}>
                {new Date(h.at).toLocaleString('en-GB')}: {h.by ?? 'Unknown'} {label(h.action)}{' '}
                {h.target ?? ''}
              </small>
            ))}
          </form>
        </Modal>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Username</th>
              <th>Role</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {data?.users.map((u) => (
              <tr key={u.id}>
                <td>{u.fullName}</td>
                <td>{u.username}</td>
                <td>{label(u.role)}</td>
                <td>
                  {((status) => <span className={`badge ${status}`}>{status}</span>)(
                    !u.active ? 'Inactive' : u.locked ? 'Locked' : 'Active',
                  )}
                </td>
                <td>
                  <button onClick={() => open(u)}>Manage</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
