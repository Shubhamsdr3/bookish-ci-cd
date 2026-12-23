type Props = {
  loginFailed: boolean;
};

export function LoginPage({ loginFailed }: Props) {
  return (
    <main className="login-page">
      <h1>Bookish Builds</h1>
      <p>Start a QA build or a Play draft.</p>
      {loginFailed && <p className="error">GitHub login did not finish. Try again.</p>}
      <a className="button primary" href="/api/auth/login">
        Login with GitHub
      </a>
    </main>
  );
}
