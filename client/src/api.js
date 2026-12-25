import { loading, markError } from './ui';

// "quiet" is for background checks, which should not show the loading gear.
export async function api(path, body, { quiet = false } = {}) {
  if (!quiet) loading(true);
  try {
    let res;
    try {
      res = await fetch(`/api${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'pos' },
        body: body && JSON.stringify(body),
      });
    } catch {
      throw new Error(markError('Cannot reach the server. Check your network connection.'));
    }
    const data = await res.json().catch(() => null);
    if (res.ok) return data ?? {};
    if (res.status === 401 && !path.startsWith('/auth/')) location.reload(); // session ended
    const fallback =
      res.status === 429
        ? 'Too many attempts. Wait 15 minutes and try again.'
        : 'The server is not responding. Make sure it is running, then try again.';
    throw new Error(markError(data?.error ?? fallback));
  } finally {
    if (!quiet) loading(false);
  }
}
