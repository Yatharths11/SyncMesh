import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { AppConfig } from '../../config/app-config.service.js';
import { REDIS_CLIENT, REDIS_SUBSCRIBER } from './redis.constants.js';

function connect(url: string, role: string): Redis {
  const logger = new Logger(`Redis:${role}`);
  const client = new Redis(url, {
    maxRetriesPerRequest: 3,
    // Reconnect with capped backoff; subscriptions are restored by ioredis.
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
  });
  client.on('error', (err) => logger.error(err.message));
  client.on('ready', () => logger.log('connected'));
  return client;
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [AppConfig],
      useFactory: (config: AppConfig) => connect(config.redisUrl, 'client'),
    },
    {
      provide: REDIS_SUBSCRIBER,
      inject: [AppConfig],
      useFactory: (config: AppConfig) => connect(config.redisUrl, 'subscriber'),
    },
  ],
  exports: [REDIS_CLIENT, REDIS_SUBSCRIBER],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(
    @Inject(REDIS_CLIENT) private readonly client: Redis,
    @Inject(REDIS_SUBSCRIBER) private readonly subscriber: Redis,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled([this.client.quit(), this.subscriber.quit()]);
  }
}
