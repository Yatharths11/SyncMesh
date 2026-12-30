import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Redis } from 'ioredis';
import { DataSource } from 'typeorm';
import { AppConfig } from '../../config/app-config.service.js';
import { Public } from '../decorators/public.decorator.js';
import { REDIS_CLIENT } from '../redis/redis.constants.js';

@Controller('health')
@Public()
@SkipThrottle()
export class HealthController {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly config: AppConfig,
  ) {}

  @Get()
  async check() {
    const [pg, redis] = await Promise.allSettled([this.db.query('SELECT 1'), this.redis.ping()]);
    const status = {
      instance: this.config.instanceName,
      postgres: pg.status === 'fulfilled' ? 'up' : 'down',
      redis: redis.status === 'fulfilled' ? 'up' : 'down',
    };
    if (status.postgres === 'down' || status.redis === 'down') {
      throw new ServiceUnavailableException(status);
    }
    return status;
  }
}
