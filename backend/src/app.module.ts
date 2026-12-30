import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Redis } from 'ioredis';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { AuthModule } from './auth/auth.module.js';
import { ClusterModule } from './common/cluster/cluster.module.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { HealthController } from './common/health/health.controller.js';
import { RedisThrottlerStorage } from './common/redis/redis-throttler.storage.js';
import { REDIS_CLIENT } from './common/redis/redis.constants.js';
import { RedisModule } from './common/redis/redis.module.js';
import { AppConfig } from './config/app-config.service.js';
import { AppConfigModule } from './config/config.module.js';
import { buildDataSourceOptions } from './database/typeorm.options.js';
import { DocumentsModule } from './documents/documents.module.js';
import { SharingModule } from './sharing/sharing.module.js';
import { SyncModule } from './sync/sync.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        pinoHttp: {
          level: config.logLevel,
          base: { instance: config.instanceName },
          genReqId: (req, res) => {
            const id = (req.headers['x-request-id'] as string | undefined) ?? randomUUID();
            res.setHeader('x-request-id', id);
            return id;
          },
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.body.password',
              'req.body.refreshToken',
            ],
            censor: '[redacted]',
          },
          customLogLevel: (_req, res, err) =>
            err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
          transport: config.isProduction
            ? undefined
            : { target: 'pino-pretty', options: { singleLine: true, translateTime: 'HH:MM:ss.l' } },
        },
      }),
    }),
    TypeOrmModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        ...buildDataSourceOptions(config.databaseUrl),
        entities: [], // registered per feature module via forFeature()
        autoLoadEntities: true,
        migrationsRun: config.runMigrations,
      }),
    }),
    RedisModule,
    ClusterModule,
    ThrottlerModule.forRootAsync({
      inject: [REDIS_CLIENT, AppConfig],
      useFactory: (redis: Redis, config: AppConfig) => ({
        // Generous default for normal API use; auth routes override it.
        throttlers: [{ name: 'default', limit: 120, ttl: 60_000 }],
        storage: new RedisThrottlerStorage(redis),
        // e2e suites register dozens of users from one IP; limits are covered by their own test.
        skipIf: () => config.isTest && process.env.THROTTLE_IN_TESTS !== 'true',
      }),
    }),
    UsersModule,
    AuthModule,
    DocumentsModule,
    SyncModule,
    SharingModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
