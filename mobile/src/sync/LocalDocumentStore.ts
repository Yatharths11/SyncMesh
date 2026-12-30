import type { KeyValueStore } from '../storage/kv';
import { readJson } from '../storage/kv';
import { fromBase64, toBase64 } from './binary';
import type { SerializedOutbox } from './Outbox';

/**
 * On-device persistence for Yjs documents: the React Native counterpart of
 * y-indexeddb, on top of AsyncStorage.
 *
 * Per document:
 *   doc:<id>:state   base64 Yjs update holding the *whole* local state,
 *                    including edits the server hasn't seen yet
 *   doc:<id>:outbox  the unacknowledged subset of that state (see Outbox)
 *   doc:<id>:meta    timestamps for the status indicator
 *
 * plus one index, `sync:pending`, mapping document id -> pending edit count,
 * so the app can find documents with unsent work at launch without opening
 * every document.
 *
 * State and outbox are written in the same setMany call. If they could
 * disagree, the app might believe an edit was sent when it was not.
 */
export interface StoredDocument {
  state: Uint8Array | null;
  outbox: SerializedOutbox | null;
  meta: DocumentMeta;
}

export interface DocumentMeta {
  /** Last time the server acknowledged everything we had (epoch ms). */
  lastSyncedAt: number | null;
}

export type PendingIndex = Record<string, number>;

const PENDING_INDEX = 'sync:pending';
const stateKey = (id: string) => `doc:${id}:state`;
const outboxKey = (id: string) => `doc:${id}:outbox`;
const metaKey = (id: string) => `doc:${id}:meta`;

export class LocalDocumentStore {
  /** Serialises index writes: two documents saving at once must not lose each other's entry. */
  private indexChain: Promise<unknown> = Promise.resolve();

  constructor(private readonly kv: KeyValueStore) {}

  async load(documentId: string): Promise<StoredDocument> {
    const raw = await this.kv.getMany([
      stateKey(documentId),
      outboxKey(documentId),
      metaKey(documentId),
    ]);
    const state = raw[stateKey(documentId)];
    return {
      state: state ? fromBase64(state) : null,
      outbox: parse<SerializedOutbox>(raw[outboxKey(documentId)]),
      meta: parse<DocumentMeta>(raw[metaKey(documentId)]) ?? { lastSyncedAt: null },
    };
  }

  async save(
    documentId: string,
    state: Uint8Array,
    outbox: SerializedOutbox,
    meta: DocumentMeta,
    pendingEdits: number,
  ): Promise<void> {
    await this.kv.setMany({
      [stateKey(documentId)]: toBase64(state),
      [outboxKey(documentId)]: JSON.stringify(outbox),
      [metaKey(documentId)]: JSON.stringify(meta),
    });
    await this.updateIndex(index => {
      if (pendingEdits > 0) index[documentId] = pendingEdits;
      else delete index[documentId];
    });
  }

  async remove(documentId: string): Promise<void> {
    await this.kv.removeMany([stateKey(documentId), outboxKey(documentId), metaKey(documentId)]);
    await this.updateIndex(index => {
      delete index[documentId];
    });
  }

  async has(documentId: string): Promise<boolean> {
    return (await this.kv.getItem(stateKey(documentId))) !== null;
  }

  /** Documents with edits the server hasn't acknowledged. */
  async pendingIndex(): Promise<PendingIndex> {
    return (await readJson<PendingIndex>(this.kv, PENDING_INDEX)) ?? {};
  }

  private updateIndex(mutate: (index: PendingIndex) => void): Promise<void> {
    const run = this.indexChain.then(async () => {
      const index = await this.pendingIndex();
      mutate(index);
      await this.kv.setItem(PENDING_INDEX, JSON.stringify(index));
    });
    this.indexChain = run.catch(() => undefined);
    return run;
  }
}

function parse<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
