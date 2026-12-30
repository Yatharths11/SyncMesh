import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AppConfig } from '../config/app-config.service.js';
import type { AccessTokenClaims, AuthenticatedUser } from './auth.types.js';
import { SessionRevocationCache } from './session-revocation.cache.js';

/** Issues and verifies access tokens. Shared by the HTTP guard and the WebSocket handshake. */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly revocations: SessionRevocationCache,
    private readonly config: AppConfig,
  ) {}

  signAccessToken(userId: string, sessionId: string): { token: string; expiresIn: number } {
    const claims: AccessTokenClaims = { sub: userId, sid: sessionId };
    const expiresIn = this.config.jwtAccessTtlSeconds;
    return { token: this.jwt.sign(claims, { expiresIn }), expiresIn };
  }

  async verifyAccessToken(token: string): Promise<AuthenticatedUser> {
    let claims: AccessTokenClaims & { exp?: number };
    try {
      claims = await this.jwt.verifyAsync<AccessTokenClaims & { exp?: number }>(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    if (!claims.sub || !claims.sid) {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    if (await this.revocations.isRevoked(claims.sid)) {
      throw new UnauthorizedException('Session has been revoked');
    }
    return {
      userId: claims.sub,
      sessionId: claims.sid,
      tokenExpiresAt: claims.exp ? claims.exp * 1000 : undefined,
    };
  }
}
