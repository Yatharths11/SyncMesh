import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../src/common/redis/redis.constants.js';
import { api, connectSocket, registerUser, type RunningInstance, startInstance } from './helpers.js';

describe('auth & device sessions (e2e)', () => {
  let node: RunningInstance;

  beforeAll(async () => {
    node = await startInstance('auth-test');
  });
  afterAll(() => node.close());

  it('rotates refresh tokens and revokes the session when an old one is replayed', async () => {
    const u = await registerUser(node.url, 'rotate');

    const first = await api(node.url, 'POST', '/auth/refresh', { body: { refreshToken: u.refreshToken } });
    expect(first.status).toBe(200);
    expect(first.body.refreshToken).not.toBe(u.refreshToken);

    // Attacker replays the token that was already rotated away.
    const replay = await api(node.url, 'POST', '/auth/refresh', { body: { refreshToken: u.refreshToken } });
    expect(replay.status).toBe(401);

    // ...which kills the whole session, including the legitimate new token.
    const legit = await api(node.url, 'POST', '/auth/refresh', { body: { refreshToken: first.body.refreshToken } });
    expect(legit.status).toBe(401);
    const me = await api(node.url, 'GET', '/users/me', { token: first.body.accessToken });
    expect(me.status).toBe(401);
  });

  it('lists sessions and signs out another device immediately, including its sockets', async () => {
    const phone = await registerUser(node.url, 'multi');
    const tablet = await api(node.url, 'POST', '/auth/login', {
      body: { email: phone.email, password: 'password123', deviceName: 'iPad', platform: 'ios' },
    });
    expect(tablet.status).toBe(200);

    const list = await api(node.url, 'GET', '/auth/sessions', { token: phone.accessToken });
    expect(list.body).toHaveLength(2);
    expect(list.body.find((s: any) => s.current).id).toBe(phone.sessionId);

    const tabletSocket = await connectSocket(node.url, tablet.body.tokens.accessToken);
    const kicked = new Promise<void>((resolve) => tabletSocket.on('disconnect', () => resolve()));

    const revoke = await api(node.url, 'DELETE', `/auth/sessions/${tablet.body.sessionId}`, { token: phone.accessToken });
    expect(revoke.status).toBe(204);

    await kicked;
    const after = await api(node.url, 'GET', '/users/me', { token: tablet.body.tokens.accessToken });
    expect(after.status).toBe(401);
    const stillMe = await api(node.url, 'GET', '/users/me', { token: phone.accessToken });
    expect(stillMe.status).toBe(200);
  });

  it('rate-limits credential endpoints per client', async () => {
    // Start from a clean window so the test is repeatable.
    const redis = node.app.get<Redis>(REDIS_CLIENT);
    const keys = await redis.keys('throttle:*');
    if (keys.length) await redis.del(...keys);

    process.env.THROTTLE_IN_TESTS = 'true';
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 7; i++) {
        const res = await api(node.url, 'POST', '/auth/login', { body: { email: 'nobody@syncmesh.dev', password: 'wrong' } });
        statuses.push(res.status);
      }
      expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
      expect(statuses.slice(5)).toEqual([429, 429]);
    } finally {
      delete process.env.THROTTLE_IN_TESTS;
    }
  });

  it('rejects sockets without a valid token', async () => {
    await expect(connectSocket(node.url, 'not-a-token')).rejects.toThrow('UNAUTHORIZED');
  });
});
