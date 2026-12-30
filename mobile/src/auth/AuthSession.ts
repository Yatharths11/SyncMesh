import { ApiError, type HttpClient } from '../api/http';
import type { AuthResult, TokenPair } from '../api/types';
import type { SecureTokenStore } from './secureTokenStore';

export type SignOutReason = 'user' | 'expired' | 'revoked';

/** Refresh this long before the access token actually expires. */
const EXPIRY_MARGIN_MS = 60_000;

/**
 * Owns the credentials of the signed-in device.
 *
 *  - The access token (15 min) lives only in memory.
 *  - The refresh token (30 days, rotated on every use) lives in the Keychain.
 *  - Refreshes are single-flight. The server treats a second use of an old
 *    refresh token as theft and revokes the session, so two concurrent
 *    refreshes would sign the user out. Every caller shares one request.
 *  - The new refresh token is written to the Keychain *before* anyone gets
 *    the new access token. If the app dies mid-refresh, we keep a token the
 *    server will accept.
 *
 * Being offline never signs anyone out. Only an explicit 401 from the
 * refresh endpoint (expired or revoked session) does.
 */
export class AuthSession {
  private access: { token: string; expiresAt: number } | null = null;
  private refreshToken: string | null = null;
  private inflight: Promise<string | null> | null = null;
  private readonly signedOutListeners = new Set<(reason: SignOutReason) => void>();

  constructor(
    private readonly http: HttpClient,
    private readonly secure: SecureTokenStore,
    private readonly now: () => number = Date.now,
  ) {}

  /** At launch: is there a stored session to resume? (No network needed.) */
  async restore(): Promise<boolean> {
    this.refreshToken = await this.secure.load();
    return this.refreshToken !== null;
  }

  get isSignedIn(): boolean {
    return this.refreshToken !== null;
  }

  /** After login/register. */
  async establish(result: AuthResult): Promise<void> {
    await this.adopt(result.tokens);
  }

  /**
   * A valid access token, refreshing if needed. Null when signed out.
   * Throws NetworkError when a refresh is needed but the server is unreachable.
   */
  async getAccessToken(opts: { forceRefresh?: boolean } = {}): Promise<string | null> {
    if (!this.refreshToken) return null;
    if (!opts.forceRefresh && this.access && this.access.expiresAt - this.now() > EXPIRY_MARGIN_MS) {
      return this.access.token;
    }
    return this.refresh();
  }

  onSignedOut(listener: (reason: SignOutReason) => void): () => void {
    this.signedOutListeners.add(listener);
    return () => this.signedOutListeners.delete(listener);
  }

  /** Best-effort server logout, then forget everything locally. */
  async signOut(): Promise<void> {
    const token = this.access?.token;
    if (token) await this.http.request('POST', '/auth/logout', { token, timeoutMs: 5_000 }).catch(() => {});
    await this.forget('user');
  }

  /** The server told us this session is over (revoked from another device). */
  async handleRevoked(): Promise<void> {
    await this.forget('revoked');
  }

  private refresh(): Promise<string | null> {
    this.inflight ??= this.doRefresh().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async doRefresh(): Promise<string | null> {
    const presented = this.refreshToken;
    if (!presented) return null;
    try {
      const tokens = await this.http.request<TokenPair>('POST', '/auth/refresh', {
        body: { refreshToken: presented },
      });
      await this.adopt(tokens);
      return tokens.accessToken;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 400)) {
        await this.forget('expired');
        return null;
      }
      throw err; // NetworkError, 429, 5xx: keep the session, try later
    }
  }

  private async adopt(tokens: TokenPair): Promise<void> {
    await this.secure.save(tokens.refreshToken);
    this.refreshToken = tokens.refreshToken;
    this.access = {
      token: tokens.accessToken,
      expiresAt: this.now() + tokens.accessTokenExpiresIn * 1000,
    };
  }

  private async forget(reason: SignOutReason): Promise<void> {
    const wasSignedIn = this.refreshToken !== null;
    this.refreshToken = null;
    this.access = null;
    await this.secure.clear().catch(() => {});
    if (wasSignedIn) for (const l of this.signedOutListeners) l(reason);
  }
}
