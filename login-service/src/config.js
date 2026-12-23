export function loadConfig(env = process.env) {
  const config = {
    githubClientId: env.GITHUB_CLIENT_ID,
    githubClientSecret: env.GITHUB_CLIENT_SECRET,
    sessionSecret: env.SESSION_SECRET,
    appOrigin: env.APP_ORIGIN,
    port: Number(env.PORT || 8080),
  };

  const missing = ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'SESSION_SECRET', 'APP_ORIGIN']
    .filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`Missing settings: ${missing.join(', ')}`);
  }
  if (config.sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET must be at least 32 characters.');
  }

  const origin = new URL(config.appOrigin);
  if (origin.origin !== config.appOrigin) {
    throw new Error('APP_ORIGIN must be an origin only, like https://bookish-builds.web.app');
  }

  return config;
}
