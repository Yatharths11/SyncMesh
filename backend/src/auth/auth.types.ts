/** Claims carried in the short-lived access JWT. */
export interface AccessTokenClaims {
  /** User id. */
  sub: string;
  /** Device session id; lets us revoke a single device instantly. */
  sid: string;
}

/** The principal attached to every authenticated request / socket. */
export interface AuthenticatedUser {
  userId: string;
  sessionId: string;
  /** Epoch ms when the presenting access token expires (used by long-lived sockets). */
  tokenExpiresAt?: number;
}

export interface TokenPair {
  accessToken: string;
  /** Seconds until the access token expires, so clients can refresh proactively. */
  accessTokenExpiresIn: number;
  /** Opaque `<sessionId>.<secret>`; rotated on every use. */
  refreshToken: string;
  refreshTokenExpiresAt: string;
}
