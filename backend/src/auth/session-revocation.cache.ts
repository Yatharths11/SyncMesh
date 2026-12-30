import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../common/redis/redis.constants.js';
import { AppConfig } from '../config/app-config.service.js';

/**
 * Deny-list of revoked session ids, kept in Redis.
 *
 * Access tokens are stateless JWTs, so on their own they stay valid until
 * they expire. Checking this set on every request makes "Sign out that
 * device" take effect immediately, at the cost of one Redis GET instead of a
 * Postgres query. Entries only need to live as long as the longest-lived
 * access token, after which the JWT expiry does the job by itself.
 */
@Injectable()
export class SessionRevocationCache {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly config: AppConfig,
  ) {}

  private key(sessionId: string): string {
    return `auth:revoked-session:${sessionId}`;
  }

  async markRevoked(sessionId: string): Promise<void> {
    // +60s of slack covers clock skew between instances.
    await this.redis.set(this.key(sessionId), '1', 'EX', this.config.jwtAccessTtlSeconds + 60);
  }

  async isRevoked(sessionId: string): Promise<boolean> {
    return (await this.redis.exists(this.key(sessionId))) === 1;
  }
}
