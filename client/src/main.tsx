import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

function App() {
  const [message, setMessage] = useState('Checking the system…');

  useEffect(() => {
    fetch('/api/health')
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data: { branch: string | null } = await res.json();
        setMessage(`Connected to the database. Branch: ${data.branch}`);
      })
      .catch(() => setMessage('Cannot reach the system. Check that the server and database are running.'));
  }, []);

  return (
    <main>
      <h1>Beverage POS</h1>
      <p role="status">{message}</p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
