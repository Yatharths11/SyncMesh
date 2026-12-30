import type { Socket } from 'socket.io-client';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as Y from 'yjs';
import { connectSocket, emitAck } from './helpers.js';

const REMOTE = Symbol('remote');

/**
 * A headless client that speaks the same protocol as the mobile app's
 * SyncProvider: state-vector handshake on join, then streamed updates.
 * Its own doc lives across disconnects, just like the app's persisted doc,
 * so we can simulate "edit while offline, reconnect later".
 */
export class TestSyncClient {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  socket: Socket | null = null;
  role: string | null = null;
  /**
   * Local updates the server hasn't acknowledged yet (the app persists this
   * as its outbox). A state vector alone can't answer "is everything saved?"
   * because Yjs deletions don't advance the state vector.
   */
  readonly pending = new Map<number, Uint8Array>();
  private seq = 0;

  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    readonly documentId: string,
  ) {
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      const id = ++this.seq;
      this.pending.set(id, update);
      // Offline edits just wait in the outbox; the next handshake covers them.
      if (this.socket?.connected && this.role) void this.send(update, [id]);
    });
  }

  get body(): Y.Text {
    return this.doc.getText('body');
  }

  async connect(): Promise<void> {
    this.socket = await connectSocket(this.baseUrl, this.token);
    this.socket.on('doc:update', ({ documentId, update }: { documentId: string; update: ArrayBuffer }) => {
      if (documentId === this.documentId) Y.applyUpdate(this.doc, new Uint8Array(update), REMOTE);
    });
    this.socket.on('awareness:update', ({ documentId, update }: { documentId: string; update: ArrayBuffer }) => {
      if (documentId === this.documentId) awarenessProtocol.applyAwarenessUpdate(this.awareness, new Uint8Array(update), REMOTE);
    });

    const ack = await emitAck(this.socket, 'doc:join', {
      documentId: this.documentId,
      stateVector: Y.encodeStateVector(this.doc),
    });
    if (!ack.ok) throw new Error(`join failed: ${ack.error.code}`);
    Y.applyUpdate(this.doc, new Uint8Array(ack.update), REMOTE);

    // Sync step 2: push whatever the server is missing (our offline edits).
    // The diff covers every pending outbox entry, so a successful ack clears them all.
    const covered = [...this.pending.keys()];
    const missing = Y.encodeStateAsUpdate(this.doc, new Uint8Array(ack.stateVector));
    if (covered.length > 0 && hasContent(missing)) await this.send(missing, covered);
    else covered.forEach((id) => this.pending.delete(id));
    this.role = ack.role;
  }

  async send(update: Uint8Array, outboxIds: number[] = []): Promise<any> {
    const ack = await emitAck(this.socket!, 'doc:update', { documentId: this.documentId, update });
    if (ack.ok) outboxIds.forEach((id) => this.pending.delete(id));
    return ack;
  }

  publishPresence(state: Record<string, unknown>): void {
    this.awareness.setLocalState(state);
    const update = awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID]);
    this.socket?.emit('awareness:update', { documentId: this.documentId, update });
  }

  /** True when the server has durably acknowledged every local change. */
  get fullySynced(): boolean {
    return this.pending.size === 0;
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
  }
}

/** An update with no structs and no deletions is "nothing to send". */
export function hasContent(update: Uint8Array): boolean {
  const decoded = Y.decodeUpdate(update);
  return decoded.structs.length > 0 || decoded.ds.clients.size > 0;
}
