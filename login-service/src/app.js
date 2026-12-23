import express from 'express';
import {
  buildAuthorizeUrl,
  createLoginSecrets,
  exchangeCode,
  revokeToken,
  sameValue,
} from './githubOAuth.js';
import {
  clearSessionCookie,
  openSession,
  readSessionCookie,
  sealSession,
  sessionCookie,
} from './sessionCookie.js';

const LOGIN_WINDOW_SECONDS = 10 * 60;
const HANDOFF_WINDOW_SECONDS = 2 * 60;

export function createApp(config, { fetch: fetchFn = fetch } = {}) {
  const app = express();
  const secure = config.appOrigin.startsWith('https://');

  app.disable('x-powered-by');
  app.use(express.json({ limit: '4kb' }));

  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });

  function readSession(req) {
    const value = readSessionCookie(req.headers.cookie);
    if (!value) {
      return null;
    }
    return openSession(value, config.sessionSecret);
  }

  function writeSession(res, data, maxAgeSeconds) {
    const value = sealSession(
      { ...data, expiresAt: Date.now() + maxAgeSeconds * 1000 },
      config.sessionSecret,
    );
    res.set('Set-Cookie', sessionCookie(value, { secure, maxAgeSeconds }));
  }

  function clearSession(res) {
    res.set('Set-Cookie', clearSessionCookie(secure));
  }

  function onlyFromThisApp(req, res, next) {
    const origin = req.headers.origin;
    if (req.headers['x-bookish-request'] !== '1') {
      res.status(403).json({ error: 'Request is not from Bookish Builds.' });
      return;
    }
    if (origin !== config.appOrigin) {
      res.status(403).json({ error: 'Request is not from Bookish Builds.' });
      return;
    }
    next();
  }

  app.get('/api/health', (req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/login', (req, res) => {
    const { state, codeVerifier, codeChallenge } = createLoginSecrets();
    writeSession(res, { type: 'pending', state, codeVerifier }, LOGIN_WINDOW_SECONDS);
    res.redirect(302, buildAuthorizeUrl(config, { state, codeChallenge }));
  });

  app.get('/api/auth/callback', async (req, res) => {
    const pending = readSession(req);
    const { code, state } = req.query;

    if (!pending || pending.type !== 'pending' || typeof code !== 'string' || !sameValue(state, pending.state)) {
      clearSession(res);
      res.redirect(303, '/?login=failed');
      return;
    }

    try {
      const accessToken = await exchangeCode(config, { code, codeVerifier: pending.codeVerifier }, fetchFn);
      writeSession(res, { type: 'token', accessToken }, HANDOFF_WINDOW_SECONDS);
      res.redirect(303, '/');
    } catch (error) {
      console.error('GitHub login failed:', error.message);
      clearSession(res);
      res.redirect(303, '/?login=failed');
    }
  });

  app.post('/api/auth/token', onlyFromThisApp, (req, res) => {
    const session = readSession(req);
    clearSession(res);
    if (!session || session.type !== 'token') {
      res.status(401).json({ error: 'No login is waiting.' });
      return;
    }
    res.json({ access_token: session.accessToken });
  });

  app.post('/api/auth/logout', onlyFromThisApp, async (req, res) => {
    clearSession(res);
    const header = req.headers.authorization || '';
    const accessToken = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (accessToken) {
      try {
        await revokeToken(config, accessToken, fetchFn);
      } catch (error) {
        console.error('GitHub logout failed:', error.message);
      }
    }
    res.status(204).end();
  });

  return app;
}
