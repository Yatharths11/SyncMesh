import type { Ack, DocumentRole } from './protocol';

/**
 * offline:    no usable connection (no network, or we gave up for now)
 * connecting: trying to (re)establish the socket
 * online:     socket connected and authenticated
 */
export type ConnectionState = 'offline' | 'connecting' | 'online';

/** What a document's sync session hears from the shared socket. */
export interface DocumentChannelHandlers {
  onConnection(state: ConnectionState): void;
  onUpdate(update: Uint8Array): void;
  onAwareness(update: Uint8Array): void;
  onAccessChanged(role: DocumentRole | null): void;
  onDeleted(): void;
}

/**
 * The seam between per-document sync logic and the socket. SyncClient is
 * the Socket.io implementation; tests plug in an in-memory server instead,
 * so DocumentSync's offline/reconnect behaviour is tested without a network.
 */
export interface SyncTransport {
  readonly connection: ConnectionState;
  /** Request/response over the socket. Resolves (never rejects) with an Ack. */
  request<T extends object>(event: string, payload: object, timeoutMs?: number): Promise<Ack<T>>;
  /** Fire-and-forget; dropped while offline. */
  emit(event: string, payload: object): void;
  attach(documentId: string, handlers: DocumentChannelHandlers): () => void;
  /** Refresh the access token and hand it to the live socket. */
  renewAuth(): Promise<boolean>;
}
