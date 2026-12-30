import { io, type Socket } from 'socket.io-client';
import { toBytes } from './binary';
import { type Ack, ClientEvents, type DocumentRole, ServerEvents } from './protocol';
import type { ConnectionState, DocumentChannelHandlers, SyncTransport } from './transport';

export interface SyncClientOptions {
  /** API origin, e.g. http://localhost:3000 (the namespace is appended). */
  url: string;
  /** A usable access token; `forceRefresh` after the server rejected one. */
  getAccessToken: (opts?: { forceRefresh?: boolean }) => Promise<string | null>;
  /** The server ended this device's session (signed out remotely). */
  onSessionRevoked: () => void;
  onConnectionChange?: (state: ConnectionState) => void;
  /** Injectable for tests. */
  createSocket?: typeof io;
}

const MAX_AUTH_RETRIES = 3;

/**
 * One Socket.io connection shared by every open document.
 *
 * Owns reconnection and authentication; routes server events to the
 * DocumentSync sessions attached by document id. Socket.io handles the
 * transport-level backoff. We add the parts it can't know about: refreshing
 * the access token when the handshake is rejected, reconnecting at once when
 * the OS reports the network is back, and reporting an honest state.
 */
export class SyncClient implements SyncTransport {
  private socket: Socket | null = null;
  private readonly channels = new Map<string, Set<DocumentChannelHandlers>>();
  private state: ConnectionState = 'offline';
  private networkAvailable = true;
  private authFailures = 0;

  constructor(private readonly options: SyncClientOptions) {}

  get connection(): ConnectionState {
    return this.state;
  }

  start(): void {
    if (this.socket) return;
    const create = this.options.createSocket ?? io;
    const socket = create(`${this.options.url}/sync`, {
      // Websocket only, matching the server (no long-polling, no sticky sessions).
      transports: ['websocket'],
      autoConnect: false,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 15_000,
      randomizationFactor: 0.5,
      // A function, so every reconnect presents the newest token.
      auth: cb => {
        this.options
          .getAccessToken()
          .then(token => cb({ token: token ?? '' }))
          .catch(() => cb({ token: '' }));
      },
    });
    this.socket = socket;

    socket.on('connect', () => {
      this.authFailures = 0;
      this.setState('online');
    });
    socket.on('disconnect', () => {
      // `active` is false when the server kicked us; we decide what's next.
      this.setState(socket.active && this.networkAvailable ? 'connecting' : 'offline');
    });
    socket.on('connect_error', err => void this.onConnectError(err));
    socket.io.on('reconnect_attempt', () => {
      if (this.networkAvailable) this.setState('connecting');
    });

    socket.on(ServerEvents.Update, (msg: { documentId: string; update: unknown }) =>
      this.dispatch(msg.documentId, h => h.onUpdate(toBytes(msg.update))),
    );
    socket.on(ServerEvents.Awareness, (msg: { documentId: string; update: unknown }) =>
      this.dispatch(msg.documentId, h => h.onAwareness(toBytes(msg.update))),
    );
    socket.on(
      ServerEvents.AccessChanged,
      (msg: { documentId: string; role: DocumentRole | null }) =>
        this.dispatch(msg.documentId, h => h.onAccessChanged(msg.role)),
    );
    socket.on(ServerEvents.Deleted, (msg: { documentId: string }) =>
      this.dispatch(msg.documentId, h => h.onDeleted()),
    );
    socket.on(ServerEvents.AuthExpired, () => void this.renewAuth());
    socket.on(ServerEvents.SessionRevoked, () => {
      this.stop();
      this.options.onSessionRevoked();
    });

    this.setState(this.networkAvailable ? 'connecting' : 'offline');
    socket.connect();
  }

  stop(): void {
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.removeAllListeners();
      socket.io.removeAllListeners();
      socket.disconnect();
    }
    this.setState('offline');
  }

  /** Fed by NetInfo. Coming back online skips whatever backoff is pending. */
  setNetworkAvailable(available: boolean): void {
    if (available === this.networkAvailable) return;
    this.networkAvailable = available;
    if (!this.socket) return;
    if (!available) {
      if (this.state !== 'online') this.setState('offline');
      return;
    }
    if (!this.socket.connected) {
      this.setState('connecting');
      this.socket.disconnect().connect();
    }
  }

  /** Called when the app returns to the foreground. */
  reconnectIfNeeded(): void {
    if (this.socket && !this.socket.connected && this.networkAvailable) {
      this.setState('connecting');
      this.socket.connect();
    }
  }

  async request<T extends object>(event: string, payload: object, timeoutMs = 15_000): Promise<Ack<T>> {
    const socket = this.socket;
    // Socket.io would buffer this until reconnect; we'd rather fail fast and
    // let the next handshake cover it.
    if (!socket?.connected) return timeout('Not connected');
    try {
      return (await socket.timeout(timeoutMs).emitWithAck(event, payload)) as Ack<T>;
    } catch {
      return timeout('No response from server');
    }
  }

  emit(event: string, payload: object): void {
    if (this.socket?.connected) this.socket.emit(event, payload);
  }

  attach(documentId: string, handlers: DocumentChannelHandlers): () => void {
    let set = this.channels.get(documentId);
    if (!set) this.channels.set(documentId, (set = new Set()));
    set.add(handlers);
    return () => {
      set!.delete(handlers);
      if (set!.size === 0) this.channels.delete(documentId);
    };
  }

  /** Swaps a fresh access token into the live socket (no reconnect needed). */
  async renewAuth(): Promise<boolean> {
    const token = await this.options.getAccessToken({ forceRefresh: true }).catch(() => null);
    if (!token || !this.socket?.connected) return false;
    const ack = await this.request<object>(ClientEvents.RenewAuth, { accessToken: token });
    return ack.ok;
  }

  // ------------------------------------------------------------- internals

  private async onConnectError(err: Error): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    if (err.message !== 'UNAUTHORIZED') {
      // Network-level failure; Socket.io keeps retrying with backoff.
      this.setState(this.networkAvailable ? 'connecting' : 'offline');
      return;
    }
    // Rejected by the auth middleware. Socket.io does not retry these, so we
    // refresh the token and reconnect ourselves, a bounded number of times.
    // (A revoked session fails the refresh, which signs the user out.)
    if (++this.authFailures > MAX_AUTH_RETRIES) return this.setState('offline');
    const token = await this.options.getAccessToken({ forceRefresh: true }).catch(() => null);
    if (token && this.socket === socket) {
      this.setState('connecting');
      socket.connect();
    } else {
      this.setState('offline');
    }
  }

  private dispatch(documentId: string, fn: (h: DocumentChannelHandlers) => void): void {
    for (const handlers of this.channels.get(documentId) ?? []) fn(handlers);
  }

  private setState(state: ConnectionState): void {
    if (state === this.state) return;
    this.state = state;
    this.options.onConnectionChange?.(state);
    // Copy first: handlers may attach/detach while we iterate.
    for (const set of [...this.channels.values()]) {
      for (const handlers of [...set]) handlers.onConnection(state);
    }
  }
}

function timeout(message: string): Ack<never> {
  return { ok: false, error: { code: 'TIMEOUT', message } };
}
