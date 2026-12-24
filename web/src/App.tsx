import { useCallback, useEffect, useState } from 'react';
import { claimLoginToken, clearToken, logOut, readToken, saveToken } from './auth/session';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { RunPage } from './pages/RunPage';
import { readRunId, usePathname } from './routes';

export function App() {
  const pathname = usePathname();
  const runId = readRunId(pathname);
  const [token, setToken] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [loginFailed, setLoginFailed] = useState(
    new URLSearchParams(window.location.search).get('login') === 'failed',
  );

  useEffect(() => {
    let active = true;
    async function restore() {
      const saved = readToken();
      if (saved) {
        setToken(saved);
        setChecking(false);
        return;
      }
      try {
        const claimed = await claimLoginToken();
        if (claimed) {
          saveToken(claimed);
          if (active) {
            setToken(claimed);
          }
        }
      } catch {
        // The login service is not reachable. The login page stays on screen.
      } finally {
        if (active) {
          setChecking(false);
        }
      }
    }
    restore();
    return () => {
      active = false;
    };
  }, []);

  const onExpired = useCallback(() => {
    clearToken();
    setToken(null);
    setLoginFailed(true);
  }, []);

  async function onLogOut() {
    if (token) {
      await logOut(token);
    }
    setToken(null);
  }

  if (checking) {
    return <main className="login-page">Loading…</main>;
  }
  if (!token) {
    return (
      <LoginPage
        loginFailed={loginFailed}
        onToken={(value) => {
          saveToken(value);
          setToken(value);
        }}
      />
    );
  }
  if (runId !== null) {
    return <RunPage token={token} runId={runId} onLogOut={onLogOut} onExpired={onExpired} />;
  }
  return <DashboardPage token={token} onLogOut={onLogOut} onExpired={onExpired} />;
}
