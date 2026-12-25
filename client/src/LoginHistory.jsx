import { useEffect, useState } from 'react';
import { api } from './api';

const when = (value) => new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const ending = (r) =>
  r.current
    ? 'This session'
    : r.logoutAt
      ? `Out ${when(r.logoutAt)}`
      : r.active
        ? 'Still signed in elsewhere'
        : `Not logged out${r.lastActive ? `, last active ${when(r.lastActive)}` : ''}`;

export function LoginHistory() {
  const [rows, setRows] = useState([]);
  useEffect(() => void api('/auth/history', undefined, { quiet: true }).then(setRows, () => {}), []);
  return (
    <div className="tile history">
      <h3>Your recent logins</h3>
      {rows.map((r) => (
        <div className="item" key={r.id}>
          <span>In {when(r.loginAt)}</span>
          <small>{ending(r)}</small>
        </div>
      ))}
      <small>See a login that wasn’t you? Tell an admin, who can reset your password.</small>
    </div>
  );
}
