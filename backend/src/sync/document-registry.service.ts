import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as Y from 'yjs';
import { AppConfig } from '../config/app-config.service.js';
import { DocumentsService } from '../documents/documents.service.js';
import { deriveMetadata } from './document-schema.js';
import { DocumentStore } from './document-store.service.js';
import { LiveDocument, REMOTE_ORIGIN } from './live-document.js';
import { type BusMessage, SyncBus } from './sync-bus.service.js';

export class InvalidUpdateError extends Error {}

/**
 * Events consumed by the gateway to fan changes out to local sockets.
 * `origin` is the socket id that caused the change (so it can be skipped),
 * or null for changes from another instance / the server itself.
 */
export interface RegistryEvents {
  update: [documentId: string, update: Uint8Array, origin: string | null];
  awareness: [documentId: string, update: Uint8Array, origin: string | null];
}

const METADATA_DEBOUNCE_MS = 1_500;

/**
 * Owns every LiveDocument on this instance and is the only code path that
 * mutates one. The write path for an update is:
 *
 *   1. validate   - decode it; reject garbage before it touches anything
 *   2. persist    - append to Postgres and wait for COMMIT
 *   3. apply      - merge into the in-memory Y.Doc (Yjs makes this
 *                   commutative and idempotent, so order and duplicates
 *                   don't matter)
 *   4. fan out    - local sockets via 'update' event, other instances via Redis
 *   5. ack        - only now does the sender hear "saved"
 *
 * Persisting before applying means the in-memory state never contains
 * anything the database doesn't, so a crash can't make the server "forget"
 * an edit it already acknowledged, and a client's "Synced" badge is honest.
 */
@Injectable()
export class DocumentRegistry implements OnModuleDestroy {
  private readonly logger = new Logger(DocumentRegistry.name);
  private readonly live = new Map<string, LiveDocument>();
  private readonly loading = new Map<string, Promise<LiveDocument>>();
  private readonly metadataTimers = new Map<string, NodeJS.Timeout>();
  readonly events = new EventEmitter<RegistryEvents>();

  constructor(
    private readonly store: DocumentStore,
    private readonly bus: SyncBus,
    private readonly documents: DocumentsService,
    private readonly config: AppConfig,
  ) {
    this.events.setMaxListeners(20);
  }

  // ---------------------------------------------------------------- lifecycle

  /** Opens (loading if necessary) a document for a local socket. */
  async attach(documentId: string, socketId: string): Promise<LiveDocument> {
    const doc = await this.open(documentId);
    if (doc.evictionTimer) {
      clearTimeout(doc.evictionTimer);
      doc.evictionTimer = null;
    }
    doc.sockets.add(socketId);
    return doc;
  }

  /** A socket left: clear its presence and start the idle timer if it was the last one. */
  detach(documentId: string, socketId: string): void {
    const doc = this.live.get(documentId);
    if (!doc || !doc.sockets.delete(socketId)) return;

    const removal = doc.dropSocketAwareness(socketId);
    if (removal) {
      this.events.emit('awareness', documentId, removal, socketId);
      void this.bus.publish(documentId, 'awareness', removal);
    }
    if (doc.sockets.size === 0) {
      // Keep it warm briefly: mobile clients flap between networks a lot.
      doc.evictionTimer = setTimeout(() => void this.evict(documentId), this.config.docIdleEvictMs);
    }
  }

  get(documentId: string): LiveDocument | undefined {
    return this.live.get(documentId);
  }

  private open(documentId: string): Promise<LiveDocument> {
    const existing = this.live.get(documentId);
    if (existing) return Promise.resolve(existing);
    let pending = this.loading.get(documentId);
    if (!pending) {
      pending = this.load(documentId).finally(() => this.loading.delete(documentId));
      this.loading.set(documentId, pending);
    }
    return pending;
  }

  /**
   * Subscribe-then-read: we subscribe to the document's Redis channel
   * *before* reading Postgres and buffer what arrives meanwhile. Any update
   * committed elsewhere is therefore either in our read or in the buffer
   * (publishers publish after commit), never in neither. Overlap is harmless
   * because applying a Yjs update twice is a no-op.
   */
  private async load(documentId: string): Promise<LiveDocument> {
    const buffered: BusMessage[] = [];
    let target: LiveDocument | null = null;
    await this.bus.subscribe(documentId, (msg) => {
      if (target) this.onBusMessage(target, msg);
      else buffered.push(msg);
    });

    try {
      const { state, tailLength } = await this.store.load(documentId);
      const doc = new LiveDocument(documentId, state, tailLength);
      this.wire(doc);
      for (const msg of buffered) this.onBusMessage(doc, msg);
      target = doc;
      this.live.set(documentId, doc);
      this.logger.debug({ documentId, tailLength }, 'Document loaded');
      return doc;
    } catch (err) {
      await this.bus.unsubscribe(documentId).catch(() => undefined);
      throw err;
    }
  }

  private wire(doc: LiveDocument): void {
    doc.doc.on('update', (update: Uint8Array, origin: unknown) => {
      // Fires only when the update actually changed something, so duplicates
      // arriving via several paths are not re-broadcast.
      this.events.emit('update', doc.id, update, typeof origin === 'string' ? origin : null);
    });
  }

  private onBusMessage(doc: LiveDocument, msg: BusMessage): void {
    try {
      if (msg.kind === 'update') {
        Y.applyUpdate(doc.doc, msg.payload, REMOTE_ORIGIN);
      } else {
        awarenessProtocol.applyAwarenessUpdate(doc.awareness, msg.payload, REMOTE_ORIGIN);
        this.events.emit('awareness', doc.id, msg.payload, null);
      }
    } catch (err) {
      this.logger.warn({ err, documentId: doc.id }, 'Ignoring malformed bus message');
    }
  }

  private async evict(documentId: string): Promise<void> {
    const doc = this.live.get(documentId);
    if (!doc || doc.sockets.size > 0) return;
    this.live.delete(documentId);
    await this.flushMetadata(documentId, doc);
    doc.destroy();
    await this.bus.unsubscribe(documentId).catch(() => undefined);
    this.logger.debug({ documentId }, 'Document evicted');
  }

  /** Drop a document from memory immediately (deleted, or state suspected stale). */
  async forceEvict(documentId: string): Promise<void> {
    const doc = this.live.get(documentId);
    if (!doc) return;
    doc.sockets.clear();
    await this.evict(documentId);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([...this.live.keys()].map((id) => this.forceEvict(id)));
  }

  // -------------------------------------------------------------- write path

  /**
   * Accepts a client update. `origin` is the socket id (null for server
   * changes). Returns the server's state vector after applying, which the
   * client uses to know exactly which of its edits are now durable.
   */
  async applyUpdate(
    documentId: string,
    update: Uint8Array,
    authorId: string | null,
    origin: string | null,
  ): Promise<Uint8Array> {
    const doc = this.live.get(documentId) ?? (await this.open(documentId));
    validateUpdate(update);

    await this.store.append(documentId, update, authorId); // 2. persist (durable)
    Y.applyUpdate(doc.doc, update, origin ?? undefined); // 3. apply -> 4a. local fan-out
    void this.bus.publish(documentId, 'update', update); // 4b. cross-instance fan-out

    doc.tailLength += 1;
    this.scheduleMetadata(documentId);
    this.maybeCompact(doc);
    return doc.stateVector;
  }

  /**
   * Server-originated change (rename via REST, restore a version...). Built
   * as a normal Yjs update against a copy of the current state, then sent
   * through the exact same write path as a client edit, so it merges with
   * concurrent edits instead of overwriting them.
   */
  async applyServerChange(
    documentId: string,
    authorId: string,
    mutate: (doc: Y.Doc) => void,
  ): Promise<void> {
    const live = await this.open(documentId);
    const scratch = new Y.Doc();
    Y.applyUpdate(scratch, Y.encodeStateAsUpdate(live.doc));
    let update: Uint8Array | null = null;
    scratch.on('update', (u: Uint8Array) => (update = u));
    scratch.transact(() => mutate(scratch));
    scratch.destroy();
    if (update) await this.applyUpdate(documentId, update, authorId, null);
    if (live.sockets.size === 0) {
      live.evictionTimer ??= setTimeout(() => void this.evict(documentId), this.config.docIdleEvictMs);
    }
  }

  /** Presence is ephemeral: relayed, never persisted. */
  applyAwareness(documentId: string, update: Uint8Array, socketId: string): void {
    const doc = this.live.get(documentId);
    if (!doc) return;
    awarenessProtocol.applyAwarenessUpdate(doc.awareness, update, socketId);
    this.events.emit('awareness', documentId, update, socketId);
    void this.bus.publish(documentId, 'awareness', update);
  }

  // ------------------------------------------------------------- background

  private maybeCompact(doc: LiveDocument): void {
    if (doc.compacting || doc.tailLength < this.config.snapshotEveryNUpdates) return;
    doc.compacting = true;
    this.store
      .snapshot(doc.id, { kind: 'auto' })
      .then(() => {
        doc.tailLength = 0;
      })
      .catch((err) => this.logger.error({ err, documentId: doc.id }, 'Compaction failed'))
      .finally(() => {
        doc.compacting = false;
      });
  }

  /** Title/preview for the list screen, debounced so typing doesn't hammer Postgres. */
  private scheduleMetadata(documentId: string): void {
    const existing = this.metadataTimers.get(documentId);
    if (existing) clearTimeout(existing);
    this.metadataTimers.set(
      documentId,
      setTimeout(() => void this.flushMetadata(documentId), METADATA_DEBOUNCE_MS),
    );
  }

  private async flushMetadata(documentId: string, doc = this.live.get(documentId)): Promise<void> {
    const timer = this.metadataTimers.get(documentId);
    if (!timer) return;
    clearTimeout(timer);
    this.metadataTimers.delete(documentId);
    if (!doc) return;
    try {
      await this.documents.updateDerivedMetadata(documentId, deriveMetadata(doc.doc));
    } catch (err) {
      this.logger.warn({ err, documentId }, 'Failed to update document metadata');
    }
  }
}

/** Throws InvalidUpdateError for anything that isn't a well-formed Yjs update. */
function validateUpdate(update: Uint8Array): void {
  if (!(update instanceof Uint8Array) || update.byteLength === 0) {
    throw new InvalidUpdateError('Update must be a non-empty binary payload');
  }
  try {
    Y.decodeUpdate(update);
  } catch {
    throw new InvalidUpdateError('Malformed Yjs update');
  }
}
