import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const TOKEN_URL = 'https://github.com/login/oauth/access_token';

export function createLoginSecrets() {
  const state = randomBytes(32).toString('base64url');
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  return { state, codeVerifier, codeChallenge };
}

export function sameValue(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') {
    return false;
  }
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

export function callbackUrl(appOrigin) {
  return `${appOrigin}/api/auth/callback`;
}

export function buildAuthorizeUrl(config, { state, codeChallenge }) {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('client_id', config.githubClientId);
  url.searchParams.set('redirect_uri', callbackUrl(config.appOrigin));
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

export async function exchangeCode(config, { code, codeVerifier }, fetchFn) {
  const response = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      client_id: config.githubClientId,
      client_secret: config.githubClientSecret,
      code,
      redirect_uri: callbackUrl(config.appOrigin),
      code_verifier: codeVerifier,
    }),
  });
  if (!response.ok) {
    throw new Error(`GitHub token exchange failed with ${response.status}`);
  }
  const body = await response.json();
  if (!body.access_token) {
    throw new Error('GitHub did not return an access token');
  }
  return body.access_token;
}

export async function revokeToken(config, accessToken, fetchFn) {
  const credentials = Buffer.from(`${config.githubClientId}:${config.githubClientSecret}`).toString('base64');
  const response = await fetchFn(`https://api.github.com/applications/${config.githubClientId}/token`, {
    method: 'DELETE',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/json',
      'User-Agent': 'bookish-builds-login',
    },
    body: JSON.stringify({ access_token: accessToken }),
  });
  if (!response.ok) {
    throw new Error(`GitHub token revoke failed with ${response.status}`);
  }
}
