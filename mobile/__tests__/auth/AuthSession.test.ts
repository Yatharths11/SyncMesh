import { ApiClient } from '../../src/api/ApiClient';
import { HttpClient } from '../../src/api/http';
import { AuthSession } from '../../src/auth/AuthSession';
import { MemoryTokenStore } from '../../src/auth/secureTokenStore';

function json(status: number, body: unknown) {
  return { status, ok: status < 400, statusText: '', text: async () => JSON.stringify(body) } as Response;
}

const tokens = (n: number) => ({
  accessToken: `access-${n}`,
  accessTokenExpiresIn: 900,
  refreshToken: `refresh-${n}`,
  refreshTokenExpiresAt: new Date(Date.now() + 1e9).toISOString(),
});

describe('AuthSession', () => {
  it('shares one refresh between concurrent callers (reuse detection would revoke on two)', async () => {
    let refreshCalls = 0;
    const fetchImpl = jest.fn(async (url: string) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCalls++;
        await new Promise<void>(r => setTimeout(r, 10));
        return json(200, tokens(refreshCalls));
      }
      return json(404, {});
    }) as unknown as typeof fetch;
    const store = new MemoryTokenStore('refresh-0');
    const auth = new AuthSession(new HttpClient('http://api', fetchImpl), store);
    await auth.restore();

    const results = await Promise.all([auth.getAccessToken(), auth.getAccessToken(), auth.getAccessToken()]);
    expect(results).toEqual(['access-1', 'access-1', 'access-1']);
    expect(refreshCalls).toBe(1);
    expect(await store.load()).toBe('refresh-1');
    // Still fresh: no further network calls.
    expect(await auth.getAccessToken()).toBe('access-1');
    expect(refreshCalls).toBe(1);
  });

  it('stays signed in when offline, signs out when the server rejects the session', async () => {
    let mode: 'offline' | 'revoked' = 'offline';
    const fetchImpl = jest.fn(async () => {
      if (mode === 'offline') throw new TypeError('Network request failed');
      return json(401, { statusCode: 401, error: 'Unauthorized', message: 'Invalid or expired refresh token' });
    }) as unknown as typeof fetch;
    const auth = new AuthSession(new HttpClient('http://api', fetchImpl), new MemoryTokenStore('refresh-0'));
    await auth.restore();
    const signedOut = jest.fn();
    auth.onSignedOut(signedOut);

    await expect(auth.getAccessToken()).rejects.toThrow('No connection');
    expect(auth.isSignedIn).toBe(true);
    expect(signedOut).not.toHaveBeenCalled();

    mode = 'revoked';
    expect(await auth.getAccessToken()).toBeNull();
    expect(auth.isSignedIn).toBe(false);
    expect(signedOut).toHaveBeenCalledWith('expired');
  });

  it('retries an API call once with a refreshed token after a 401', async () => {
    let n = 0;
    const fetchImpl = jest.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/auth/refresh')) return json(200, tokens(++n));
      const auth = (init.headers as Record<string, string>).Authorization;
      return auth === 'Bearer access-2' ? json(200, { id: 'me' }) : json(401, { message: 'expired' });
    }) as unknown as typeof fetch;
    const http = new HttpClient('http://api', fetchImpl);
    const auth = new AuthSession(http, new MemoryTokenStore('refresh-0'));
    await auth.restore();
    const api = new ApiClient(http, auth);
    await expect(api.me()).resolves.toEqual({ id: 'me' });
    expect(n).toBe(2);
  });
});
