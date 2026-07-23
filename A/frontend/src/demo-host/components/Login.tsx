import { useState } from 'react';
import { useStore } from '../state/store';
import { login as apiLogin, setToken, ApiError } from '../api/client';

export function Login() {
  const { state, dispatch } = useStore();
  const [username, setUsername] = useState('demo');
  const [password, setPassword] = useState('demo123');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { token } = await apiLogin(username, password);
      setToken(token);
      dispatch({ type: 'login', auth: { token, username } });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.kind === 'auth' ? 'Invalid username or password.' : err.kind === 'network' ? 'Cannot reach the server.' : err.message);
      } else {
        setError('Login failed.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={onSubmit}>
        <h1>Document Library</h1>
        <p className="login-sub">Sign in to view and edit shared documents.</p>

        {state.sessionExpired && (
          <div className="banner banner-warn" role="status">
            Your session expired. Please sign in again.
          </div>
        )}
        {error && (
          <div className="banner banner-error" role="alert">
            {error}
          </div>
        )}

        <label>
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>

        <button className="btn-primary login-submit" type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>

        <p className="login-hint">
          Seeded users: <code>demo / demo123</code> · <code>alice / alice123</code>
        </p>
      </form>
    </div>
  );
}
