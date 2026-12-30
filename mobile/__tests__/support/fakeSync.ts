import * as Y from 'yjs';
import type { Ack, DocumentRole } from '../../src/sync/protocol';
import type {
  ConnectionState,
  DocumentChannelHandlers,
  SyncTransport,
} from '../../src/sync/transport';

/**
 * An in-memory stand-in for the backend's sync gateway with the same
 * semantics: state-vector join, role checks, store-then-ack, fan-out to the
 * other joined clients. Lets DocumentSync's offline behaviour be tested
 * deterministically. The integration suite runs the same engine against
 * the real server.
 */
export class FakeSyncServer {
  readonly doc = new Y.Doc();
  readonly roles = new Map<FakeTransport, DocumentRole>();
  private readonly joined = new Set<FakeTransport>();
  /** Simulates "stored, but the ack never made it back". */
  loseNextAck = false;
  updatesReceived = 0;

  get text(): string {
    return this.doc.getText('body').toString();
  }

  connect(role: DocumentRole = 'editor'): FakeTransport {
    const t = new FakeTransport(this);
    this.roles.set(t, role);
    return t;
  }

  leave(t: FakeTransport): void {
    this.joined.delete(t);
  }

  async handle(t: FakeTransport, event: string, payload: any): Promise<Ack<any>> {
    await Promise.resolve(); // never answer synchronously, like a real socket
    if (event === 'doc:join') {
      this.joined.add(t);
      return {
        ok: true,
        role: this.roles.get(t)!,
        update: Y.encodeStateAsUpdate(this.doc, payload.stateVector),
        stateVector: Y.encodeStateVector(this.doc),
        awareness: null,
      };
    }
    if (event === 'doc:update') {
      if (!this.joined.has(t)) return fail('NOT_JOINED');
      if (this.roles.get(t) === 'viewer') return fail('FORBIDDEN');
      this.updatesReceived++;
      Y.applyUpdate(this.doc, payload.update);
      for (const other of this.joined) if (other !== t) other.deliver(payload.update);
      if (this.loseNextAck) {
        this.loseNextAck = false;
        return fail('TIMEOUT');
      }
      return { ok: true, stateVector: Y.encodeStateVector(this.doc) };
    }
    return fail('INVALID_PAYLOAD');
  }
}

function fail(code: any): Ack<any> {
  return { ok: false, error: { code, message: code } };
}

export class FakeTransport implements SyncTransport {
  connection: ConnectionState = 'offline';
  private handlers: DocumentChannelHandlers | null = null;

  constructor(private readonly server: FakeSyncServer) {}

  setOnline(online: boolean): void {
    this.connection = online ? 'online' : 'offline';
    if (!online) this.server.leave(this);
    this.handlers?.onConnection(this.connection);
  }

  async request<T extends object>(event: string, payload: object): Promise<Ack<T>> {
    if (this.connection !== 'online') return fail('TIMEOUT');
    return this.server.handle(this, event, payload);
  }

  emit(event: string): void {
    if (event === 'doc:leave') this.server.leave(this);
  }

  attach(_documentId: string, handlers: DocumentChannelHandlers): () => void {
    this.handlers = handlers;
    return () => {
      this.handlers = null;
    };
  }

  async renewAuth(): Promise<boolean> {
    return true;
  }

  deliver(update: Uint8Array): void {
    if (this.connection === 'online') this.handlers?.onUpdate(update);
  }
}

/** Polls until `predicate` holds (sync work is async but quick in tests). */
export async function eventually(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('condition not met in time');
    await new Promise<void>(r => setTimeout(r, 5));
  }
}
