import * as awarenessProtocol from 'y-protocols/awareness';
import * as Y from 'yjs';
import { toBytes } from './binary';
import { readDocument } from './documentSchema';
import type { LocalDocumentStore } from './LocalDocumentStore';
import { Outbox } from './Outbox';
import {
  ClientEvents,
  type DocumentRole,
  type JoinResult,
  MAX_UPDATE_BYTES,
  type SyncErrorCode,
  type UpdateResult,
} from './protocol';
import type { ConnectionState, SyncTransport } from './transport';

/** Transaction origins. Anything else (including `undefined`) is a local edit. */
export const ORIGIN_REMOTE = Symbol('remote');
export const ORIGIN_LOAD = Symbol('load');

export type SyncProblem =
  /** Local edits exist but we may no longer write (role became viewer). */
  | 'read-only'
  /** The document is gone for us: deleted, or our access was removed. */
  | 'unavailable'
  /** The server rejected an update as malformed. Should never happen. */
  | 'rejected';

export interface DocumentSyncState {
  documentId: string;
  connection: ConnectionState;
  /** Handshake done: the server has sent everything we lacked. */
  joined: boolean;
  role: DocumentRole | null;
  /** Local edits not yet durably acknowledged by the server. */
  pendingEdits: number;
  /** False while the latest edits are only in memory (not yet on disk). */
  savedLocally: boolean;
  lastSyncedAt: number | null;
  /** When offline edits were last merged with changes made elsewhere. */
  lastMergedAt: number | null;
  problem: SyncProblem | null;
}

export interface DocumentSyncOptions {
  transport: SyncTransport;
  store: LocalDocumentStore;
  /** Runs before each join (registers documents created offline). */
  beforeJoin?: (documentId: string) => Promise<void>;
  now?: () => number;
  /** Batch keystrokes for this long before sending. */
  sendDelayMs?: number;
  /** Debounce for writing to disk. */
  persistDelayMs?: number;
  /** Upper bound on how long an edit can sit only in memory. */
  persistMaxWaitMs?: number;
  requestTimeoutMs?: number;
}

type Listener = (state: DocumentSyncState) => void;

const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 30_000;
const COMPACT_THRESHOLD = 64;

/**
 * Keeps one Y.Doc in sync with the server and with disk.
 *
 * The write path for a keystroke:
 *   1. the editor applies it to the Y.Doc (instant; the UI never waits)
 *   2. the update goes into the Outbox and is scheduled for disk
 *   3. if joined, it is sent; the server's ack removes it from the Outbox
 *
 * Reconnecting is a Yjs state-vector handshake (see protocol.ts). Because
 * the diff covers every outbox entry, a successful handshake makes all
 * offline edits durable at once, however long we were away.
 */
export class DocumentSync {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);

  private outbox = new Outbox();
  private readonly listeners = new Set<Listener>();
  private state: DocumentSyncState;
  private detachChannel: (() => void) | null = null;

  /** Bumped on every (re)join and disconnect, so stale async work can tell it lost. */
  private generation = 0;
  private closed = false;
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = RETRY_MIN_MS;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private persistDeadline: number | null = null;
  private persistChain: Promise<void> = Promise.resolve();
  private changesSincePersist = 0;
  private awarenessTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly now: () => number;
  private readonly sendDelayMs: number;
  private readonly persistDelayMs: number;
  private readonly persistMaxWaitMs: number;
  private readonly requestTimeoutMs: number;

  constructor(readonly documentId: string, private readonly options: DocumentSyncOptions) {
    this.now = options.now ?? Date.now;
    this.sendDelayMs = options.sendDelayMs ?? 30;
    this.persistDelayMs = options.persistDelayMs ?? 250;
    this.persistMaxWaitMs = options.persistMaxWaitMs ?? 1_000;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 15_000;
    this.state = {
      documentId,
      connection: options.transport.connection,
      joined: false,
      role: null,
      pendingEdits: 0,
      savedLocally: true,
      lastSyncedAt: null,
      lastMergedAt: null,
      problem: null,
    };
  }

  // ------------------------------------------------------------- lifecycle

  /** Loads the on-device copy, then joins if a connection is available. */
  async open(): Promise<void> {
    const stored = await this.options.store.load(this.documentId);
    if (stored.state) Y.applyUpdate(this.doc, stored.state, ORIGIN_LOAD);
    this.outbox = Outbox.fromJSON(stored.outbox);
    this.setState({
      pendingEdits: this.outbox.pendingEdits,
      lastSyncedAt: stored.meta.lastSyncedAt,
    });

    this.doc.on('update', this.onDocUpdate);
    this.awareness.on('update', this.onAwarenessUpdate);
    this.detachChannel = this.options.transport.attach(this.documentId, {
      onConnection: s => this.onConnection(s),
      onUpdate: u => Y.applyUpdate(this.doc, u, ORIGIN_REMOTE),
      onAwareness: u => awarenessProtocol.applyAwarenessUpdate(this.awareness, u, ORIGIN_REMOTE),
      onAccessChanged: role => this.onAccessChanged(role),
      onDeleted: () => this.becomeUnavailable(),
    });
    if (this.options.transport.connection === 'online') void this.join();
  }

  /** Persists everything and lets go of the socket channel. Safe to call twice. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.generation++;
    this.clearTimers();
    if (this.state.joined) {
      this.options.transport.emit(ClientEvents.Leave, { documentId: this.documentId });
    }
    this.detachChannel?.();
    this.doc.off('update', this.onDocUpdate);
    await this.persistNow();
    this.awareness.destroy();
    this.doc.destroy();
    this.listeners.clear();
  }

  getState(): DocumentSyncState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Resolves true once every local edit is acknowledged, false if that
   * doesn't happen within `timeoutMs` (or the document hits a problem).
   */
  whenSynced(timeoutMs: number): Promise<boolean> {
    const done = (s: DocumentSyncState) => s.joined && s.pendingEdits === 0;
    if (done(this.state)) return Promise.resolve(true);
    return new Promise(resolve => {
      const timer = setTimeout(() => finish(false), timeoutMs);
      const unsubscribe = this.subscribe(s => {
        if (done(s)) finish(true);
        else if (s.problem) finish(false);
      });
      function finish(ok: boolean) {
        clearTimeout(timer);
        unsubscribe();
        resolve(ok);
      }
    });
  }

  /** Writes pending state to disk right away (app going to background). */
  flush(): Promise<void> {
    return this.persistNow();
  }

  /** Publishes this user's presence (name, colour, cursor) to collaborators. */
  setPresence(fields: Record<string, unknown>): void {
    const current = this.awareness.getLocalState() ?? {};
    this.awareness.setLocalState({ ...current, ...fields });
  }

  // ---------------------------------------------------------------- events

  private readonly onDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin !== ORIGIN_REMOTE && origin !== ORIGIN_LOAD) {
      this.outbox.add(update);
      this.setState({ pendingEdits: this.outbox.pendingEdits });
      if (this.state.joined && this.canWrite()) this.scheduleSend();
    }
    // Remote changes are persisted too, so the document is complete offline.
    if (origin !== ORIGIN_LOAD) this.schedulePersist();
  };

  private readonly onAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ): void => {
    if (origin === ORIGIN_REMOTE || !this.state.joined) return;
    const mine = this.doc.clientID;
    if (![...added, ...updated, ...removed].includes(mine)) return;
    // Cursor moves are chatty; ~12 frames a second is plenty for presence.
    if (this.awarenessTimer) return;
    this.awarenessTimer = setTimeout(() => {
      this.awarenessTimer = null;
      this.sendOwnAwareness();
    }, 80);
  };

  private onConnection(connection: ConnectionState): void {
    if (connection === 'online') {
      this.setState({ connection });
      void this.join();
      return;
    }
    // Lost the socket: anything in flight may or may not have landed. The
    // next handshake settles it, so make it all resendable.
    this.generation++;
    this.clearTimers();
    this.outbox.releaseInFlight();
    this.dropRemotePresence();
    this.setState({ connection, joined: false });
  }

  private onAccessChanged(role: DocumentRole | null): void {
    if (!role) return this.becomeUnavailable();
    this.setState({ role });
    if (role === 'viewer' && !this.outbox.isEmpty) this.setState({ problem: 'read-only' });
  }

  private becomeUnavailable(): void {
    this.generation++;
    this.clearTimers();
    this.dropRemotePresence();
    this.setState({ joined: false, problem: 'unavailable' });
  }

  // ------------------------------------------------------------- handshake

  private async join(): Promise<void> {
    if (this.closed || this.state.problem === 'unavailable') return;
    const generation = ++this.generation;
    this.clearRetry();
    this.outbox.releaseInFlight();
    this.setState({ joined: false });

    try {
      await this.options.beforeJoin?.(this.documentId);
    } catch {
      if (generation === this.generation) this.scheduleRetry();
      return;
    }
    if (generation !== this.generation) return;

    const hadLocalEdits = !this.outbox.isEmpty;
    const joinAck = await this.options.transport.request<JoinResult>(
      ClientEvents.Join,
      { documentId: this.documentId, stateVector: Y.encodeStateVector(this.doc) },
      this.requestTimeoutMs,
    );
    if (generation !== this.generation || this.closed) return; // superseded
    if (!joinAck.ok) return this.onJoinFailed(joinAck.error.code);

    // Sync step 1 result: everything the server had that we didn't.
    const before = readDocument(this.doc);
    Y.applyUpdate(this.doc, toBytes(joinAck.update), ORIGIN_REMOTE);
    const remoteChangedText = !sameText(before, readDocument(this.doc));
    if (joinAck.awareness) {
      awarenessProtocol.applyAwarenessUpdate(
        this.awareness,
        toBytes(joinAck.awareness),
        ORIGIN_REMOTE,
      );
    }
    this.retryDelay = RETRY_MIN_MS;
    this.setState({
      joined: true,
      role: joinAck.role,
      problem: null,
      // Offline edits on both sides were just combined by the CRDT.
      lastMergedAt: hadLocalEdits && remoteChangedText ? this.now() : this.state.lastMergedAt,
    });
    this.sendOwnAwareness();

    // Sync step 2: send what the server lacks. The state-vector diff is
    // computed in the same synchronous block as `covered`, so it contains
    // every one of those outbox entries (and the full delete set, which
    // carries offline deletions).
    const covered = this.outbox.ids();
    if (covered.length === 0) return this.markSyncedIfIdle();
    if (!this.canWrite()) return this.setState({ problem: 'read-only' });
    this.outbox.markInFlight(covered);
    const missing = Y.encodeStateAsUpdate(this.doc, toBytes(joinAck.stateVector));
    await this.sendUpdate(missing, covered, generation);
    // Edits typed during the handshake are not in `covered`; send them now.
    if (generation === this.generation) this.scheduleSend();
  }

  private onJoinFailed(code: SyncErrorCode): void {
    switch (code) {
      case 'NOT_FOUND':
        return this.becomeUnavailable();
      case 'AUTH_EXPIRED':
      case 'UNAUTHORIZED':
        void this.options.transport.renewAuth().then(ok => {
          if (ok && !this.closed) void this.join();
          else this.scheduleRetry();
        });
        return;
      default:
        // TIMEOUT, INTERNAL...: try again with backoff while still connected.
        return this.scheduleRetry();
    }
  }

  // ------------------------------------------------------------------ send

  private scheduleSend(): void {
    if (this.sendTimer || this.closed) return;
    this.sendTimer = setTimeout(() => {
      this.sendTimer = null;
      void this.flushOutbox();
    }, this.sendDelayMs);
  }

  private async flushOutbox(): Promise<void> {
    if (!this.state.joined || !this.canWrite()) return;
    const batch = this.outbox.takeUnsent();
    if (!batch) return;
    await this.sendUpdate(batch.update, batch.ids, this.generation);
  }

  private async sendUpdate(update: Uint8Array, ids: number[], generation: number): Promise<void> {
    if (update.byteLength > MAX_UPDATE_BYTES) {
      this.outbox.releaseInFlight(ids);
      return this.setState({ problem: 'rejected' });
    }
    const ack = await this.options.transport.request<UpdateResult>(
      ClientEvents.Update,
      { documentId: this.documentId, update },
      this.requestTimeoutMs,
    );

    if (ack.ok) {
      // Acks are honoured even from an older generation: the server stored it either way.
      this.outbox.ack(ids);
      this.setState({ pendingEdits: this.outbox.pendingEdits });
      this.markSyncedIfIdle();
      this.schedulePersist();
      return;
    }

    this.outbox.releaseInFlight(ids);
    if (this.closed || generation !== this.generation) return;
    switch (ack.error.code) {
      case 'AUTH_EXPIRED':
      case 'UNAUTHORIZED':
        if (await this.options.transport.renewAuth()) this.scheduleSend();
        return;
      case 'NOT_JOINED':
        return void this.join();
      case 'FORBIDDEN':
        return this.setState({ problem: 'read-only' });
      case 'NOT_FOUND':
        return this.becomeUnavailable();
      case 'INVALID_UPDATE':
      case 'INVALID_PAYLOAD':
        return this.setState({ problem: 'rejected' });
      default:
        // TIMEOUT / INTERNAL: keep the edits; retry shortly, and the next
        // handshake covers them anyway if the connection is really gone.
        this.retryTimer ??= setTimeout(() => {
          this.retryTimer = null;
          this.scheduleSend();
        }, this.nextRetryDelay());
    }
  }

  private markSyncedIfIdle(): void {
    if (this.state.joined && this.outbox.isEmpty) {
      this.setState({ lastSyncedAt: this.now(), pendingEdits: 0 });
    }
  }

  private canWrite(): boolean {
    return this.state.role !== 'viewer';
  }

  // -------------------------------------------------------------- presence

  private sendOwnAwareness(): void {
    if (!this.state.joined || this.awareness.getLocalState() === null) return;
    const update = awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID]);
    this.options.transport.emit(ClientEvents.Awareness, { documentId: this.documentId, update });
  }

  /** Other people's cursors are stale the moment we lose the connection. */
  private dropRemotePresence(): void {
    const others = [...this.awareness.getStates().keys()].filter(id => id !== this.doc.clientID);
    if (others.length > 0) {
      awarenessProtocol.removeAwarenessStates(this.awareness, others, ORIGIN_REMOTE);
    }
  }

  // ----------------------------------------------------------- persistence

  private schedulePersist(): void {
    this.changesSincePersist++;
    if (this.state.savedLocally) this.setState({ savedLocally: false });
    const now = this.now();
    this.persistDeadline ??= now + this.persistMaxWaitMs;
    const delay = Math.max(0, Math.min(this.persistDelayMs, this.persistDeadline - now));
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => void this.persistNow(), delay);
  }

  private persistNow(): Promise<void> {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = null;
    this.persistDeadline = null;
    // Chained so writes land in order; each write snapshots state when it runs.
    this.persistChain = this.persistChain.then(async () => {
      const snapshotOf = this.changesSincePersist;
      if (!this.state.joined && this.outbox.size > COMPACT_THRESHOLD) this.outbox.compact();
      try {
        await this.options.store.save(
          this.documentId,
          Y.encodeStateAsUpdate(this.doc),
          this.outbox.toJSON(),
          { lastSyncedAt: this.state.lastSyncedAt },
          this.outbox.pendingEdits,
        );
      } catch {
        // Disk full or similar: keep the in-memory copy and try again later.
        if (!this.closed) this.persistTimer = setTimeout(() => void this.persistNow(), 2_000);
        return;
      }
      if (this.changesSincePersist === snapshotOf && !this.closed) {
        this.changesSincePersist = 0;
        this.setState({ savedLocally: true });
      }
    });
    return this.persistChain;
  }

  // --------------------------------------------------------------- helpers

  private scheduleRetry(): void {
    if (this.closed || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.options.transport.connection === 'online') void this.join();
    }, this.nextRetryDelay());
  }

  private nextRetryDelay(): number {
    const delay = this.retryDelay;
    this.retryDelay = Math.min(this.retryDelay * 2, RETRY_MAX_MS);
    return delay * (0.75 + Math.random() * 0.5);
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private clearTimers(): void {
    this.clearRetry();
    if (this.sendTimer) clearTimeout(this.sendTimer);
    this.sendTimer = null;
    if (this.awarenessTimer) clearTimeout(this.awarenessTimer);
    this.awarenessTimer = null;
  }

  private setState(patch: Partial<DocumentSyncState>): void {
    let changed = false;
    for (const key of Object.keys(patch) as Array<keyof DocumentSyncState>) {
      if (this.state[key] !== patch[key]) changed = true;
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }
}

function sameText(a: { title: string; body: string }, b: { title: string; body: string }) {
  return a.title === b.title && a.body === b.body;
}
