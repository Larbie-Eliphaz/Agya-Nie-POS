import { useEffect, useRef } from 'react';

// A window that pops out over the page. Esc or the × closes it; clicking outside does not,
// so a half-filled form is never lost by accident.
export function Modal({ onClose, children }) {
  const box = useRef(null);
  useEffect(() => {
    const dialog = box.current;
    dialog.showModal();
    return () => {
      // Notices shown inside this window stay on screen after it closes.
      dialog.querySelectorAll(':scope > .toast, :scope > .loader').forEach((n) => document.body.append(n));
      dialog.close();
    };
  }, []);
  return (
    <dialog className="modal" ref={box} onCancel={(e) => (e.preventDefault(), onClose())}>
      <button type="button" className="close" aria-label="Close" onClick={onClose}>
        ×
      </button>
      {children}
    </dialog>
  );
}
