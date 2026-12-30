import type { DocumentRegistrar } from './DocumentRegistrar';
import { DocumentSync, type DocumentSyncState } from './DocumentSync';
import type { LocalDocumentStore } from './LocalDocumentStore';
import type { SyncTransport } from './transport';

interface Entry {
  ready: Promise<DocumentSync>;
  refs: number;
  closing: Promise<void> | null;
}

export interface DocumentManagerOptions {
  transport: SyncTransport;
  store: LocalDocumentStore;
  registrar: DocumentRegistrar;
  onState: (state: DocumentSyncState) => void;
}

/** How long a released document stays open to finish sending its edits. */
const LINGER_MS = 15_000;
const DRAIN_TIMEOUT_MS = 30_000;

/**
 * Owns the open DocumentSync sessions, reference-counted.
 *
 * The editor acquires a document while it is on screen. Leaving the editor
 * doesn't drop unsent edits: a released document stays open until its outbox
 * is empty (or a short timeout). When the connection returns, `drainPending`
 * opens every document that still has queued edits, even ones never opened
 * again since, and syncs them in the background.
 */
export class DocumentManager {
  private readonly entries = new Map<string, Entry>();
  private draining: Promise<void> | null = null;

  constructor(private readonly options: DocumentManagerOptions) {}

  acquire(documentId: string): Promise<DocumentSync> {
    let entry = this.entries.get(documentId);
    if (entry?.closing) {
      // Re-opened while closing: wait for the close, then start fresh.
      const closing = entry.closing;
      this.entries.delete(documentId);
      return closing.then(() => this.acquire(documentId));
    }
    if (!entry) {
      const sync = new DocumentSync(documentId, {
        transport: this.options.transport,
        store: this.options.store,
        beforeJoin: id => this.options.registrar.ensureRegistered(id),
      });
      sync.subscribe(this.options.onState);
      entry = { ready: sync.open().then(() => sync), refs: 0, closing: null };
      this.entries.set(documentId, entry);
      entry.ready.then(s => this.options.onState(s.getState())).catch(() => {});
    }
    entry.refs++;
    return entry.ready;
  }

  release(documentId: string): void {
    const entry = this.entries.get(documentId);
    if (!entry || entry.refs === 0) return;
    entry.refs--;
    if (entry.refs > 0) return;
    void entry.ready.then(async sync => {
      if (sync.getState().pendingEdits > 0 && this.options.transport.connection === 'online') {
        await sync.whenSynced(LINGER_MS);
      }
      if (entry.refs === 0 && this.entries.get(documentId) === entry && !entry.closing) {
        entry.closing = sync.close();
        await entry.closing;
        if (this.entries.get(documentId) === entry) this.entries.delete(documentId);
      }
    });
  }

  /** Syncs every document with queued edits. Safe to call repeatedly. */
  drainPending(): Promise<void> {
    this.draining ??= this.doDrain().finally(() => {
      this.draining = null;
    });
    return this.draining;
  }

  /** App going to background: get everything onto disk. */
  async flushAll(): Promise<void> {
    await Promise.all([...this.entries.values()].map(e => e.ready.then(s => s.flush())));
  }

  async closeAll(): Promise<void> {
    const entries = [...this.entries.values()];
    this.entries.clear();
    await Promise.all(entries.map(e => e.ready.then(s => s.close()).catch(() => {})));
  }

  /** Forget the local copy (and its unsent edits) and start over from the server. */
  async discardLocal(documentId: string): Promise<void> {
    const entry = this.entries.get(documentId);
    this.entries.delete(documentId);
    if (entry) await entry.ready.then(s => s.close()).catch(() => {});
    await this.options.store.remove(documentId);
    await this.options.registrar.forget(documentId);
  }

  private async doDrain(): Promise<void> {
    const ids = new Set([
      ...Object.keys(await this.options.store.pendingIndex()),
      ...(await this.options.registrar.pendingIds()),
    ]);
    for (const id of ids) {
      if (this.options.transport.connection !== 'online') return;
      const sync = await this.acquire(id);
      try {
        await sync.whenSynced(DRAIN_TIMEOUT_MS);
      } finally {
        this.release(id);
      }
    }
  }
}
