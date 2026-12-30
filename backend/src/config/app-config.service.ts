import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from './env.validation.js';

/**
 * Typed facade over ConfigService so the rest of the code base never deals
 * with stringly-typed `config.get('SOME_KEY')` calls.
 */
@Injectable()
export class AppConfig {
  constructor(private readonly config: ConfigService<EnvironmentVariables, true>) {}

  private get<K extends keyof EnvironmentVariables>(key: K): EnvironmentVariables[K] {
    return this.config.get(key, { infer: true });
  }

  get isProduction(): boolean {
    return this.get('NODE_ENV') === 'production';
  }
  get isTest(): boolean {
    return this.get('NODE_ENV') === 'test';
  }
  get port(): number {
    return this.get('PORT');
  }
  get instanceName(): string {
    return this.get('INSTANCE_NAME');
  }
  get corsOrigins(): string[] {
    return this.get('CORS_ORIGINS')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);
  }
  get logLevel(): string {
    return this.get('LOG_LEVEL');
  }
  get databaseUrl(): string {
    return this.get('DATABASE_URL');
  }
  get redisUrl(): string {
    return this.get('REDIS_URL');
  }
  get runMigrations(): boolean {
    return this.get('RUN_MIGRATIONS');
  }
  get jwtAccessSecret(): string {
    return this.get('JWT_ACCESS_SECRET');
  }
  get jwtAccessTtlSeconds(): number {
    return this.get('JWT_ACCESS_TTL_SECONDS');
  }
  get refreshTokenTtlMs(): number {
    return this.get('REFRESH_TOKEN_TTL_DAYS') * 24 * 60 * 60 * 1000;
  }
  get snapshotEveryNUpdates(): number {
    return this.get('SNAPSHOT_EVERY_N_UPDATES');
  }
  get docIdleEvictMs(): number {
    return this.get('DOC_IDLE_EVICT_MS');
  }
  get inviteLinkBase(): string {
    return this.get('INVITE_LINK_BASE');
  }
}
