import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';

const config = {
  githubClientId: 'client-id',
  githubClientSecret: 'client-secret',
  sessionSecret: 'a-session-secret-that-is-long-enough-123',
  appOrigin: 'http://localhost:5173',
};

function cookieFrom(response) {
  const cookies = response.headers['set-cookie'] || [];
  const session = cookies.find((cookie) => cookie.startsWith('__session='));
  return session ? session.split(';')[0] : '';
}

function fakeGitHub(calls) {
  return async (url, options) => {
    calls.push({ url, options });
    if (url === 'https://github.com/login/oauth/access_token') {
      return new Response(
        JSON.stringify({
          access_token: 'user-token',
          refresh_token: 'refresh-token',
          token_type: 'bearer',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (String(url).includes('/applications/client-id/token')) {
      return new Response(null, { status: 204 });
    }
    return new Response('not found', { status: 404 });
  };
}

async function startLogin(app) {
  const response = await request(app).get('/api/auth/login');
  const authorizeUrl = new URL(response.headers.location);
  return {
    response,
    authorizeUrl,
    cookie: cookieFrom(response),
    state: authorizeUrl.searchParams.get('state'),
  };
}

test('login sends the user to GitHub with state and PKCE', async () => {
  const app = createApp(config, { fetch: fakeGitHub([]) });
  const { response, authorizeUrl, cookie } = await startLogin(app);

  assert.equal(response.status, 302);
  assert.equal(authorizeUrl.origin + authorizeUrl.pathname, 'https://github.com/login/oauth/authorize');
  assert.equal(authorizeUrl.searchParams.get('client_id'), 'client-id');
  assert.equal(authorizeUrl.searchParams.get('redirect_uri'), 'http://localhost:5173/api/auth/callback');
  assert.equal(authorizeUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authorizeUrl.searchParams.get('code_challenge').length, 43);
  assert.equal(authorizeUrl.searchParams.get('prompt'), 'select_account');
  assert.ok(authorizeUrl.searchParams.get('state'));
  assert.match(response.headers['set-cookie'][0], /__session=/);
  assert.match(response.headers['set-cookie'][0], /HttpOnly/i);
  assert.match(response.headers['set-cookie'][0], /SameSite=Lax/i);
  assert.ok(cookie);
});

test('callback exchanges the code and keeps the token out of the URL', async () => {
  const calls = [];
  const app = createApp(config, { fetch: fakeGitHub(calls) });
  const { authorizeUrl, cookie, state } = await startLogin(app);

  const callback = await request(app)
    .get(`/api/auth/callback?code=one-time-code&state=${state}`)
    .set('Cookie', cookie);

  assert.equal(callback.status, 303);
  assert.equal(callback.headers.location, '/');
  assert.equal(callback.headers.location.includes('user-token'), false);

  const exchange = calls.find((call) => call.url === 'https://github.com/login/oauth/access_token');
  const body = JSON.parse(exchange.options.body);
  assert.equal(body.client_id, 'client-id');
  assert.equal(body.client_secret, 'client-secret');
  assert.equal(body.code, 'one-time-code');
  assert.equal(body.redirect_uri, 'http://localhost:5173/api/auth/callback');

  const challenge = createHash('sha256').update(body.code_verifier).digest('base64url');
  assert.equal(challenge, authorizeUrl.searchParams.get('code_challenge'));

  const handoff = await request(app)
    .post('/api/auth/token')
    .set('Cookie', cookieFrom(callback))
    .set('X-Bookish-Request', '1')
    .set('Origin', config.appOrigin);

  assert.equal(handoff.status, 200);
  assert.deepEqual(handoff.body, { access_token: 'user-token' });
  assert.equal(handoff.body.refresh_token, undefined);
});

test('callback rejects a state that does not match', async () => {
  const calls = [];
  const app = createApp(config, { fetch: fakeGitHub(calls) });
  const { cookie } = await startLogin(app);

  const callback = await request(app)
    .get('/api/auth/callback?code=one-time-code&state=wrong-state')
    .set('Cookie', cookie);

  assert.equal(callback.status, 303);
  assert.equal(callback.headers.location, '/?login=failed');
  assert.equal(calls.length, 0);
});

test('callback rejects a request with no login cookie', async () => {
  const calls = [];
  const app = createApp(config, { fetch: fakeGitHub(calls) });

  const callback = await request(app).get('/api/auth/callback?code=one-time-code&state=anything');

  assert.equal(callback.status, 303);
  assert.equal(callback.headers.location, '/?login=failed');
  assert.equal(calls.length, 0);
});

test('callback rejects a tampered login cookie', async () => {
  const calls = [];
  const app = createApp(config, { fetch: fakeGitHub(calls) });
  const { cookie, state } = await startLogin(app);
  const tampered = cookie.slice(0, -2) + 'aa';

  const callback = await request(app)
    .get(`/api/auth/callback?code=one-time-code&state=${state}`)
    .set('Cookie', tampered);

  assert.equal(callback.headers.location, '/?login=failed');
  assert.equal(calls.length, 0);
});

test('token handoff needs the custom header and the app origin', async () => {
  const app = createApp(config, { fetch: fakeGitHub([]) });
  const { cookie, state } = await startLogin(app);
  const callback = await request(app)
    .get(`/api/auth/callback?code=one-time-code&state=${state}`)
    .set('Cookie', cookie);
  const tokenCookie = cookieFrom(callback);

  const missingHeader = await request(app)
    .post('/api/auth/token')
    .set('Cookie', tokenCookie)
    .set('Origin', config.appOrigin);
  assert.equal(missingHeader.status, 403);

  const otherOrigin = await request(app)
    .post('/api/auth/token')
    .set('Cookie', tokenCookie)
    .set('X-Bookish-Request', '1')
    .set('Origin', 'https://evil.example');
  assert.equal(otherOrigin.status, 403);
});

test('token handoff does not return a token before login finishes', async () => {
  const app = createApp(config, { fetch: fakeGitHub([]) });
  const { cookie } = await startLogin(app);

  const handoff = await request(app)
    .post('/api/auth/token')
    .set('Cookie', cookie)
    .set('X-Bookish-Request', '1')
    .set('Origin', config.appOrigin);

  assert.equal(handoff.status, 401);
});

test('logout revokes the GitHub token', async () => {
  const calls = [];
  const app = createApp(config, { fetch: fakeGitHub(calls) });

  const logout = await request(app)
    .post('/api/auth/logout')
    .set('X-Bookish-Request', '1')
    .set('Origin', config.appOrigin)
    .set('Authorization', 'Bearer user-token');

  assert.equal(logout.status, 204);
  const revoke = calls.find((call) => call.url === 'https://api.github.com/applications/client-id/token');
  assert.equal(revoke.options.method, 'DELETE');
  assert.deepEqual(JSON.parse(revoke.options.body), { access_token: 'user-token' });
  const basic = Buffer.from('client-id:client-secret').toString('base64');
  assert.equal(revoke.options.headers.Authorization, `Basic ${basic}`);
});

test('the session cookie is Secure on https', async () => {
  const app = createApp({ ...config, appOrigin: 'https://bookish-builds.web.app' }, { fetch: fakeGitHub([]) });
  const { response } = await startLogin(app);
  assert.match(response.headers['set-cookie'][0], /Secure/i);
});
