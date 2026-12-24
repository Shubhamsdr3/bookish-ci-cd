import { FormEvent, useState } from 'react';

type Props = {
  loginFailed: boolean;
  onToken: (token: string) => void;
};

export function LoginPage({ loginFailed, onToken }: Props) {
  const [token, setToken] = useState('');

  function submitToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = token.trim();
    if (!value) {
      return;
    }
    onToken(value);
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <h1>Bookish Builds</h1>
        <p>Start a QA build or a Play draft.</p>
        {loginFailed && <p className="error">GitHub login did not finish. Try again.</p>}
        <a className="button primary" href="/api/auth/login">
          Login with GitHub
        </a>
        <form className="token-form" onSubmit={submitToken}>
          <label htmlFor="github-token">GitHub token</label>
          <input
            id="github-token"
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            autoComplete="off"
          />
          <button type="submit" className="button">
            Continue with token
          </button>
        </form>
      </section>
    </main>
  );
}
