import * as awarenessProtocol from 'y-protocols/awareness';
import * as Y from 'yjs';

/** Origin tag for changes that arrived from another instance via Redis. */
export const REMOTE_ORIGIN = Symbol('remote-instance');

/**
 * The in-memory replica of one document on this instance, plus the
 * awareness (presence: cursors, names) of everyone connected to it here.
 *
 * Holds no business logic: DocumentRegistry decides when to create, feed
 * and dispose of it.
 */
export class LiveDocument {
  readonly doc: Y.Doc;
  readonly awareness: awarenessProtocol.Awareness;
  /** Local sockets currently joined. */
  readonly sockets = new Set<string>();
  /** Awareness client ids owned by each local socket, so we can clear them on disconnect. */
  readonly awarenessClients = new Map<string, Set<number>>();
  /** Updates persisted since the last snapshot (by this instance's count). */
  tailLength: number;
  evictionTimer: NodeJS.Timeout | null = null;
  compacting = false;

  constructor(
    readonly id: string,
    state: Uint8Array,
    tailLength: number,
  ) {
    this.doc = new Y.Doc();
    Y.applyUpdate(this.doc, state);
    this.tailLength = tailLength;
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    // The server observes presence; it is not a participant in it.
    this.awareness.setLocalState(null);

    this.awareness.on(
      'update',
      ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        if (typeof origin !== 'string') return; // only track socket-originated states
        let owned = this.awarenessClients.get(origin);
        if (!owned) this.awarenessClients.set(origin, (owned = new Set()));
        for (const id of [...added, ...updated]) owned.add(id);
        for (const id of removed) owned.delete(id);
      },
    );
  }

  get stateVector(): Uint8Array {
    return Y.encodeStateVector(this.doc);
  }

  /** Everything the holder of `stateVector` is missing. */
  diff(stateVector: Uint8Array): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc, stateVector);
  }

  fullAwareness(): Uint8Array | null {
    const ids = [...this.awareness.getStates().keys()];
    return ids.length ? awarenessProtocol.encodeAwarenessUpdate(this.awareness, ids) : null;
  }

  /**
   * Removes the presence of a socket that left. Returns the encoded removal
   * so it can be broadcast, or null if the socket had no presence.
   */
  dropSocketAwareness(socketId: string): Uint8Array | null {
    const owned = this.awarenessClients.get(socketId);
    this.awarenessClients.delete(socketId);
    if (!owned || owned.size === 0) return null;
    const ids = [...owned];
    awarenessProtocol.removeAwarenessStates(this.awareness, ids, 'server');
    return awarenessProtocol.encodeAwarenessUpdate(this.awareness, ids);
  }

  destroy(): void {
    if (this.evictionTimer) clearTimeout(this.evictionTimer);
    this.awareness.destroy();
    this.doc.destroy();
  }
}
