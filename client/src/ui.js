// Loading gear, pop-up dialogs and notices, shared by every screen.
const make = (tag, className, text) =>
  Object.assign(document.createElement(tag), { className, textContent: text ?? '' });

let pending = 0;
let timer;
const loader = make('div', 'loader');
loader.setAttribute('role', 'status');
loader.append(make('span', 'gear', '⚙'), make('span', '', 'Please wait…'));
export function loading(on) {
  pending += on ? 1 : -1;
  clearTimeout(timer);
  // A short delay stops the gear flashing on very quick requests.
  if (pending > 0) timer = setTimeout(() => top().append(loader), 250);
  else loader.remove();
}

// The newest open window, or the page itself.
const top = () => [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;

const errors = new Set();
export const markError = (text) => (errors.add(text), text);
let toast;
export function notify(text) {
  toast?.remove();
  if (!text) return;
  const failed = errors.has(text);
  toast = make('div', failed ? 'toast error' : 'toast');
  toast.setAttribute('role', failed ? 'alert' : 'status');
  const close = make('button', '', 'OK');
  close.onclick = () => toast.remove();
  toast.append(make('span', '', text), close);
  const shown = toast;
  // Waits a moment, so a window that is just closing does not take the notice with it.
  setTimeout(() => shown === toast && top().append(shown), 30);
  if (!failed) setTimeout(() => shown.remove(), 6000); // problems stay until dismissed
}

function dialog({ message, yes, no, input }) {
  return new Promise((resolve) => {
    const box = make('dialog', 'dialog');
    const form = make('form');
    form.method = 'dialog';
    const field = input && make('input');
    if (field) Object.assign(field, { type: input, required: true, ariaLabel: message });
    const row = make('div', 'row');
    const ok = make('button', 'primary', yes);
    ok.value = 'yes';
    row.append(ok);
    if (no) {
      const cancel = make('button', '', no);
      Object.assign(cancel, { type: 'button', onclick: () => box.close('no') });
      row.append(cancel);
    }
    form.append(make('p', '', message), ...(field ? [field] : []), row);
    box.append(form);
    box.onclose = () => {
      box.remove();
      resolve(box.returnValue === 'yes' ? (field ? field.value : true) : field ? null : false);
    };
    document.body.append(box);
    box.showModal();
  });
}
export const confirm = (message) => dialog({ message, yes: 'Yes', no: 'No' });
export const prompt = (message, type = 'text') => dialog({ message, yes: 'OK', no: 'Cancel', input: type });
export const alert = (message) => dialog({ message, yes: 'OK' });

addEventListener('unhandledrejection', (e) =>
  notify(markError(e.reason?.message ?? 'Something went wrong.')),
);
