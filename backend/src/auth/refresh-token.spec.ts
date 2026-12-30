import { formatRefreshToken, generateRefreshSecret, hashesEqual, hashRefreshSecret, parseRefreshToken } from './refresh-token.js';

describe('refresh tokens', () => {
  it('round-trips session id and secret', () => {
    const secret = generateRefreshSecret();
    const token = formatRefreshToken('6f1c2a3e-1b2c-4d5e-8f90-1234567890ab', secret);
    expect(parseRefreshToken(token)).toEqual({ sessionId: '6f1c2a3e-1b2c-4d5e-8f90-1234567890ab', secret });
  });

  it('produces 256-bit secrets that never repeat', () => {
    const seen = new Set(Array.from({ length: 1000 }, generateRefreshSecret));
    expect(seen.size).toBe(1000);
    expect([...seen][0]).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('compares hashes in constant time and rejects missing values', () => {
    const h = hashRefreshSecret('abc');
    expect(hashesEqual(h, hashRefreshSecret('abc'))).toBe(true);
    expect(hashesEqual(h, hashRefreshSecret('abd'))).toBe(false);
    expect(hashesEqual(null, h)).toBe(false);
  });
});
