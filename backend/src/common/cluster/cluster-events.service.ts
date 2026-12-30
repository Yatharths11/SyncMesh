import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { EventEmitter } from 'node:events';
import { REDIS_CLIENT, REDIS_SUBSCRIBER } from '../redis/redis.constants.js';
import type { ClusterEvent, ClusterEventOf, ClusterEventType } from './cluster-events.js';

const CHANNEL = 'syncmesh:cluster';

/**
 * Broadcasts control events to all instances (including this one) over Redis.
 * Local delivery also goes through Redis on purpose: there is exactly one code
 * path for "something happened", so single-node and multi-node behave alike.
 */
@Injectable()
export class ClusterEventsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ClusterEventsService.name);
  private readonly local = new EventEmitter();
  private readonly onMessage = (channel: string, message: string) => {
    if (channel !== CHANNEL) return;
    try {
      const event = JSON.parse(message) as ClusterEvent;
      this.local.emit(event.type, event);
    } catch (err) {
      this.logger.warn({ err }, 'Dropping malformed cluster event');
    }
  };

  constructor(
    @Inject(REDIS_CLIENT) private readonly publisher: Redis,
    @Inject(REDIS_SUBSCRIBER) private readonly subscriber: Redis,
  ) {
    this.local.setMaxListeners(50);
  }

  async onModuleInit(): Promise<void> {
    this.subscriber.on('message', this.onMessage);
    await this.subscriber.subscribe(CHANNEL);
  }

  async onModuleDestroy(): Promise<void> {
    this.subscriber.off('message', this.onMessage);
    await this.subscriber.unsubscribe(CHANNEL).catch(() => undefined);
  }

  async publish(event: ClusterEvent): Promise<void> {
    await this.publisher.publish(CHANNEL, JSON.stringify(event));
  }

  on<T extends ClusterEventType>(type: T, handler: (event: ClusterEventOf<T>) => void): () => void {
    this.local.on(type, handler);
    return () => this.local.off(type, handler);
  }
}
