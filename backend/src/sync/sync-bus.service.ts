import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { REDIS_CLIENT, REDIS_SUBSCRIBER } from '../common/redis/redis.constants.js';

export type BusMessageKind = 'update' | 'awareness';

export interface BusMessage {
  documentId: string;
  kind: BusMessageKind;
  payload: Uint8Array;
}

type Handler = (message: BusMessage) => void;

const PREFIX = 'syncmesh:doc:';

/**
 * Cross-instance fan-out for document traffic over Redis pub/sub.
 *
 * Each instance subscribes only to the channels of documents it currently
 * has open (one channel per document), so traffic scales with active
 * documents per node rather than with total cluster traffic.
 *
 * Pub/sub is fire-and-forget: a message published while a node is briefly
 * disconnected from Redis is lost to that node. That's acceptable because
 * delivery to *clients* doesn't depend on it: Postgres is the source of
 * truth, and every client reconciles by state-vector exchange on (re)join,
 * which repairs any gap. Redis only provides low latency.
 */
@Injectable()
export class SyncBus implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SyncBus.name);
  /** Lets us ignore our own publications, which Redis echoes back. */
  readonly instanceId = randomUUID();
  private readonly handlers = new Map<string, Handler>();

  private readonly onMessage = (channel: Buffer, raw: Buffer) => {
    const name = channel.toString();
    if (!name.startsWith(PREFIX)) return;
    const documentId = name.slice(PREFIX.length);
    const handler = this.handlers.get(documentId);
    if (!handler) return;
    const decoded = decode(raw);
    if (!decoded || decoded.origin === this.instanceId) return;
    handler({ documentId, kind: decoded.kind, payload: decoded.payload });
  };

  constructor(
    @Inject(REDIS_CLIENT) private readonly publisher: Redis,
    @Inject(REDIS_SUBSCRIBER) private readonly subscriber: Redis,
  ) {}

  onModuleInit(): void {
    this.subscriber.on('messageBuffer', this.onMessage);
  }

  async onModuleDestroy(): Promise<void> {
    this.subscriber.off('messageBuffer', this.onMessage);
    const channels = [...this.handlers.keys()].map((id) => PREFIX + id);
    if (channels.length) await this.subscriber.unsubscribe(...channels).catch(() => undefined);
  }

  /** Resolves once Redis has confirmed the subscription. */
  async subscribe(documentId: string, handler: Handler): Promise<void> {
    this.handlers.set(documentId, handler);
    await this.subscriber.subscribe(PREFIX + documentId);
  }

  async unsubscribe(documentId: string): Promise<void> {
    this.handlers.delete(documentId);
    await this.subscriber.unsubscribe(PREFIX + documentId);
  }

  async publish(documentId: string, kind: BusMessageKind, payload: Uint8Array): Promise<void> {
    try {
      await this.publisher.publish(PREFIX + documentId, encode(this.instanceId, kind, payload));
    } catch (err) {
      // Not fatal: see class comment. Peers on other nodes catch up on resync.
      this.logger.warn({ err, documentId }, 'Failed to publish to sync bus');
    }
  }
}

/**
 * Wire format: [kind byte][36-byte origin uuid][payload]. Binary rather than
 * JSON+base64 to avoid a 33% size tax on every keystroke.
 */
const KIND_BYTE: Record<BusMessageKind, number> = { update: 1, awareness: 2 };

function encode(origin: string, kind: BusMessageKind, payload: Uint8Array): Buffer {
  return Buffer.concat([Buffer.from([KIND_BYTE[kind]]), Buffer.from(origin, 'ascii'), payload]);
}

function decode(raw: Buffer): { origin: string; kind: BusMessageKind; payload: Uint8Array } | null {
  if (raw.length < 37) return null;
  const kind = raw[0] === 1 ? 'update' : raw[0] === 2 ? 'awareness' : null;
  if (!kind) return null;
  return { kind, origin: raw.subarray(1, 37).toString('ascii'), payload: new Uint8Array(raw.subarray(37)) };
}
