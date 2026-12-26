import { useState } from 'react';
import { api } from './api';
import { Clock } from './Clock';

export function Login({ change, onDone }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError('');
    try {
      await api(change ? '/auth/password' : '/auth/login', body);
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const watchCaps = (e) => setCaps(e.getModifierState?.('CapsLock') ?? false);

  return (
    <div className="login">
      <div className="login-card">
        <div className="brand-side">
          <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
            <path d="M34 20h12v14l6 12v56H28V46l6-12z" fill="#e8a317" />
            <path d="M72 34h10v12l6 10v46H66V56l6-10z" fill="#fff" />
            <path d="M28 66h24v18H28zM66 72h22v14H66z" fill="#0e4730" />
          </svg>
          <h2 style={{color:"white"}}>Agya Nie</h2>
          <p >Wholesale and retail beverages</p>
          <Clock />
        </div>
        <form onSubmit={submit}>
          <h1>{change ? 'Choose a new password' : 'Welcome back'}</h1>
          <label>
            {change ? 'Current password' : 'Username'}
            <input
              name={change ? 'current' : 'username'}
              type={change && !show ? 'password' : 'text'}
              required
              autoFocus
              autoComplete={change ? 'current-password' : 'username'}
            />
          </label>
          <label>
            {change ? 'New password (10 or more characters)' : 'Password'}
            <input
              name={change ? 'next' : 'password'}
              type={show ? 'text' : 'password'}
              required
              minLength={change ? 10 : 1}
              onKeyUp={watchCaps}
              onKeyDown={watchCaps}
              autoComplete={change ? 'new-password' : 'current-password'}
            />
          </label>
          <label className="check">
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show password
          </label>
          {caps && <p className="warning">Caps Lock is on.</p>}
          {error && <p role="alert">{error}</p>}
          <button disabled={busy}>{change ? 'Save password' : 'Log in'}</button>
          <small>Powered by AenexTech</small>
        </form>
      </div>
    </div>
  );
}
