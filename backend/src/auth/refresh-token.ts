import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Refresh tokens are opaque: `<sessionId>.<32 random bytes, base64url>`.
 *
 * Why not a JWT? A refresh token is only ever checked by this server against
 * a database row, so self-contained claims buy nothing and make revocation
 * harder. The session id prefix gives an O(1) lookup; the secret is compared
 * by hash so a database leak doesn't leak usable tokens.
 *
 * SHA-256 (not argon2) is the right hash here: the secret has 256 bits of
 * entropy, so there is nothing for a slow KDF to protect against.
 */
export function generateRefreshSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function hashRefreshSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function formatRefreshToken(sessionId: string, secret: string): string {
  return `${sessionId}.${secret}`;
}

export function parseRefreshToken(token: string): { sessionId: string; secret: string } | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  return { sessionId: token.slice(0, dot), secret: token.slice(dot + 1) };
}

export function hashesEqual(a: string | null | undefined, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
