const TOKEN_KEY = 'bookish-builds-token';

export function readToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function saveToken(token: string) {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  sessionStorage.removeItem(TOKEN_KEY);
}

let pendingClaim: Promise<string | null> | null = null;

export function claimLoginToken(): Promise<string | null> {
  if (!pendingClaim) {
    pendingClaim = requestLoginToken().finally(() => {
      pendingClaim = null;
    });
  }
  return pendingClaim;
}

async function requestLoginToken(): Promise<string | null> {
  const response = await fetch('/api/auth/token', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Bookish-Request': '1' },
  });
  if (!response.ok) {
    return null;
  }
  const body = await response.json();
  return typeof body.access_token === 'string' ? body.access_token : null;
}

export async function logOut(token: string) {
  clearToken();
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-Bookish-Request': '1',
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    // The token is already gone from this tab.
  }
}
