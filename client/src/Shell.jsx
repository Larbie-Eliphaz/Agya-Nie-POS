import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { confirm } from './ui';
import { Icon } from './icons';
import { Clock } from './Clock';
import { PasswordChange } from './PasswordChange';

const remember = (open) => {
  try {
    localStorage.setItem('agyanie-menu', open ? 'open' : 'closed');
  } catch {
    /* the menu still works without storage */
  }
};
const startOpen = () => {
  try {
    const saved = localStorage.getItem('agyanie-menu');
    if (saved) return saved === 'open';
  } catch {
    /* fall through to the screen size */
  }
  return innerWidth > 800;
};
const initials = (name) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

function Profile({ user, role }) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState();
  const [changing, setChanging] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return;
    api('/auth/profile', undefined, { quiet: true }).then(setDetails, () => {});
    const close = (e) =>
      (e.key === 'Escape' || (e.type === 'pointerdown' && !box.current.contains(e.target))) && setOpen(false);
    addEventListener('pointerdown', close);
    addEventListener('keydown', close);
    return () => {
      removeEventListener('pointerdown', close);
      removeEventListener('keydown', close);
    };
  }, [open]);

  const rows = [
    ['Username', details?.username],
    ['Role', role],
    ['Phone', details?.phone],
    ['Address', details?.address],
    ['Employed since', details?.employedOn],
    ['Branch', details?.branch],
  ];
  return (
    <div className="profile" ref={box}>
      <button className="who" aria-label="My profile" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="avatar">{initials(user.fullName)}</span>
        <Icon name="down" size={16} />
      </button>
      {open && (
        <div className="menu">
          <span className="avatar large">{initials(user.fullName)}</span>
          <strong>{user.fullName}</strong>
          <dl>
            {rows.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value || '—'}</dd>
              </div>
            ))}
          </dl>
          <small>To change these details, ask an admin or the super admin.</small>
          <button onClick={() => (setOpen(false), setChanging(true))}>Change password</button>
        </div>
      )}
      {changing && <PasswordChange onClose={() => setChanging(false)} />}
    </div>
  );
}

export function Shell({ user, role, items, current, go, onLogout, children }) {
  const [open, setOpen] = useState(startOpen);
  const toggle = () => {
    remember(!open);
    setOpen(!open);
  };
  return (
    <div className={open ? 'layout' : 'layout closed'}>
      <aside>
        <button
          className="toggle"
          onClick={toggle}
          aria-label={open ? 'Collapse menu' : 'Expand menu'}
          aria-expanded={open}
        >
          <Icon name="menu" />
          <span className="label brand">Agya nie</span>
        </button>
        {items.map(([id, text]) => (
          <button
            key={id}
            className={current === id ? 'active' : ''}
            onClick={() => go(id)}
            title={text}
            aria-label={text}
          >
            <Icon name={id} />
            <span className="label">{text}</span>
          </button>
        ))}
        <small>Powered by Aenex Tech</small>
      </aside>
      <div className="content">
        <header>
          <Clock />
          <Profile user={user} role={role} />
          <button
            className="danger"
            onClick={async () => (await confirm('Do you want to log out?')) && onLogout()}
          >
            <Icon name="logout" size={18} /> Log out
          </button>
        </header>
        <main>{children}</main>
      </div>
    </div>
  );
}
