import { useState } from 'react';
import { api } from './api';
import { Modal } from './Modal';
import { markError, notify } from './ui';

export function PasswordChange({ onClose }) {
  const [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault();
    const { current, next, again } = Object.fromEntries(new FormData(e.currentTarget));
    if (next !== again) return notify(markError('The two new passwords do not match.'));
    setBusy(true);
    try {
      await api('/auth/password', { current, next });
      onClose();
      notify('Your password was changed. Other devices have been logged out.');
    } catch (err) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal onClose={onClose}>
      <form className="panel" onSubmit={save}>
        <h2>Change password</h2>
        <label>
          Current password
          <input name="current" type="password" required autoComplete="current-password" />
        </label>
        <label>
          New password
          <input name="next" type="password" required minLength={10} autoComplete="new-password" />
          <small>10 or more characters</small>
        </label>
        <label>
          New password again
          <input name="again" type="password" required minLength={10} autoComplete="new-password" />
        </label>
        <div className="row">
          <button disabled={busy}>Save password</button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
