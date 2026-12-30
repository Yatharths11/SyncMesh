import { Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { TokenService } from '../auth/token.service.js';
import { ClusterEventsService } from '../common/cluster/cluster-events.service.js';
import { DocumentAccessService } from '../documents/document-access.service.js';
import { can, type DocumentRole } from '../documents/document-role.js';
import { DocumentRegistry, InvalidUpdateError } from './document-registry.service.js';
import {
  type Ack,
  type AwarenessRequest,
  ClientEvents,
  type JoinAck,
  type JoinRequest,
  MAX_UPDATE_BYTES,
  ServerEvents,
  type SyncErrorCode,
  type UpdateAck,
  type UpdateRequest,
} from './sync.protocol.js';

interface SocketData {
  user: AuthenticatedUser;
  /** Documents this socket has joined, with the role it had at join time (kept fresh by access events). */
  docs: Map<string, DocumentRole>;
}
// Event maps are left untyped here; the payload types live in sync.protocol.ts.
type SyncSocket = Socket<any, any, any, SocketData>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const room = (documentId: string) => `doc:${documentId}`;

class SyncError extends Error {
  constructor(
    readonly code: SyncErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Realtime transport. Deliberately thin: it authenticates sockets, checks
 * permissions, translates events into DocumentRegistry calls and fans the
 * registry's events back out to rooms. All CRDT logic lives in the registry.
 */
@WebSocketGateway({
  namespace: '/sync',
  // Websocket only: long-polling would need sticky sessions at the load balancer.
  transports: ['websocket'],
  maxHttpBufferSize: 5_000_000,
  pingInterval: 20_000,
  pingTimeout: 20_000,
  cors: { origin: true },
})
export class SyncGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy {
  private readonly logger = new Logger(SyncGateway.name);
  private readonly unsubscribers: Array<() => void> = [];

  @WebSocketServer() private server: Namespace;

  constructor(
    private readonly tokens: TokenService,
    private readonly access: DocumentAccessService,
    private readonly registry: DocumentRegistry,
    private readonly cluster: ClusterEventsService,
  ) {}

  // ------------------------------------------------------------------ wiring

  afterInit(server: Namespace): void {
    // Authenticate during the handshake so unauthenticated sockets never connect.
    server.use((socket, next) => {
      const token = (socket.handshake.auth as { token?: unknown })?.token;
      if (typeof token !== 'string') return next(new Error('UNAUTHORIZED'));
      this.tokens
        .verifyAccessToken(token)
        .then((user) => {
          socket.data = { user, docs: new Map() } satisfies SocketData;
          next();
        })
        .catch(() => next(new Error('UNAUTHORIZED')));
    });

    const onUpdate = (documentId: string, update: Uint8Array, origin: string | null) => {
      const target = origin ? this.server.to(room(documentId)).except(origin) : this.server.to(room(documentId));
      target.emit(ServerEvents.Update, { documentId, update });
    };
    const onAwareness = (documentId: string, update: Uint8Array, origin: string | null) => {
      const target = origin ? this.server.to(room(documentId)).except(origin) : this.server.to(room(documentId));
      target.emit(ServerEvents.Awareness, { documentId, update });
    };
    this.registry.events.on('update', onUpdate);
    this.registry.events.on('awareness', onAwareness);
    this.unsubscribers.push(
      () => this.registry.events.off('update', onUpdate),
      () => this.registry.events.off('awareness', onAwareness),
      this.cluster.on('session.revoked', (e) => this.onSessionRevoked(e.sessionId)),
      this.cluster.on('document.access-changed', (e) => void this.onAccessChanged(e.documentId, e.userId)),
      this.cluster.on('document.deleted', (e) => void this.onDocumentDeleted(e.documentId)),
    );
  }

  onModuleDestroy(): void {
    for (const off of this.unsubscribers) off();
  }

  handleConnection(socket: SyncSocket): void {
    const { userId, sessionId } = socket.data.user;
    // Per-user/per-session rooms make "kick this device" a one-liner.
    void socket.join([`user:${userId}`, `session:${sessionId}`]);
    this.logger.debug({ socketId: socket.id, userId }, 'Socket connected');
  }

  handleDisconnect(socket: SyncSocket): void {
    for (const documentId of socket.data.docs?.keys() ?? []) {
      this.registry.detach(documentId, socket.id);
    }
  }

  // ---------------------------------------------------------------- handlers

  @SubscribeMessage(ClientEvents.Join)
  async join(@ConnectedSocket() socket: SyncSocket, @MessageBody() body: JoinRequest): Promise<JoinAck> {
    return this.handle(async () => {
      this.assertFreshToken(socket);
      const documentId = parseDocumentId(body);
      const stateVector = parseBinary(body?.stateVector, 'stateVector');

      const role = await this.access.getRole(documentId, socket.data.user.userId);
      if (!role) throw new SyncError('NOT_FOUND', 'Document not found');

      const doc = await this.registry.attach(documentId, socket.id);
      socket.data.docs.set(documentId, role);
      await socket.join(room(documentId));

      return {
        role,
        update: doc.diff(stateVector),
        stateVector: doc.stateVector,
        awareness: doc.fullAwareness(),
      };
    });
  }

  @SubscribeMessage(ClientEvents.Leave)
  async leave(@ConnectedSocket() socket: SyncSocket, @MessageBody() body: { documentId: string }): Promise<Ack<object>> {
    return this.handle(async () => {
      const documentId = parseDocumentId(body);
      this.leaveDocument(socket, documentId);
      return {};
    });
  }

  @SubscribeMessage(ClientEvents.Update)
  async update(@ConnectedSocket() socket: SyncSocket, @MessageBody() body: UpdateRequest): Promise<UpdateAck> {
    return this.handle(async () => {
      this.assertFreshToken(socket);
      const documentId = parseDocumentId(body);
      const update = parseBinary(body?.update, 'update');
      if (update.byteLength > MAX_UPDATE_BYTES) throw new SyncError('INVALID_PAYLOAD', 'Update too large');

      const role = socket.data.docs.get(documentId);
      if (!role) throw new SyncError('NOT_JOINED', 'Join the document before sending updates');
      if (!can.edit(role)) throw new SyncError('FORBIDDEN', 'Viewers cannot edit this document');

      const stateVector = await this.registry.applyUpdate(documentId, update, socket.data.user.userId, socket.id);
      return { stateVector };
    });
  }

  @SubscribeMessage(ClientEvents.Awareness)
  awareness(@ConnectedSocket() socket: SyncSocket, @MessageBody() body: AwarenessRequest): void {
    try {
      const documentId = parseDocumentId(body);
      if (!socket.data.docs.has(documentId)) return;
      this.registry.applyAwareness(documentId, parseBinary(body?.update, 'update'), socket.id);
    } catch {
      // Presence is best-effort; a bad frame is simply dropped.
    }
  }

  /** Lets a long-lived socket adopt a freshly refreshed access token without reconnecting. */
  @SubscribeMessage(ClientEvents.RenewAuth)
  async renewAuth(@ConnectedSocket() socket: SyncSocket, @MessageBody() body: { accessToken?: string }): Promise<Ack<object>> {
    return this.handle(async () => {
      if (typeof body?.accessToken !== 'string') throw new SyncError('INVALID_PAYLOAD', 'accessToken required');
      const next = await this.tokens.verifyAccessToken(body.accessToken).catch(() => {
        throw new SyncError('UNAUTHORIZED', 'Invalid access token');
      });
      const current = socket.data.user;
      if (next.userId !== current.userId || next.sessionId !== current.sessionId) {
        throw new SyncError('UNAUTHORIZED', 'Token belongs to a different session');
      }
      socket.data.user = next;
      return {};
    });
  }

  // ---------------------------------------------------------- cluster events

  private onSessionRevoked(sessionId: string): void {
    const sockets = this.server.to(`session:${sessionId}`);
    sockets.emit(ServerEvents.SessionRevoked, {});
    sockets.disconnectSockets(true);
  }

  private async onAccessChanged(documentId: string, userId: string): Promise<void> {
    const joined = this.localSocketsIn(`user:${userId}`).filter((s) => s.data.docs?.has(documentId));
    if (joined.length === 0) return;
    const role = await this.access.getRole(documentId, userId);
    for (const socket of joined) {
      if (role) socket.data.docs.set(documentId, role);
      else this.leaveDocument(socket, documentId);
      socket.emit(ServerEvents.AccessChanged, { documentId, role });
    }
  }

  private async onDocumentDeleted(documentId: string): Promise<void> {
    this.server.to(room(documentId)).emit(ServerEvents.Deleted, { documentId });
    for (const socket of this.localSocketsIn(room(documentId))) this.leaveDocument(socket, documentId);
    await this.registry.forceEvict(documentId);
  }

  // ----------------------------------------------------------------- helpers

  /**
   * Sockets connected to *this* instance in a room. Cluster events are
   * delivered to every instance, and each one acts on its own sockets.
   */
  private localSocketsIn(roomName: string): SyncSocket[] {
    const ids = this.server.adapter.rooms.get(roomName) ?? new Set<string>();
    return [...ids].map((id) => this.server.sockets.get(id)).filter((s): s is SyncSocket => s !== undefined);
  }

  private leaveDocument(socket: SyncSocket, documentId: string): void {
    if (!socket.data.docs.delete(documentId)) return;
    void socket.leave(room(documentId));
    this.registry.detach(documentId, socket.id);
  }

  private assertFreshToken(socket: SyncSocket): void {
    const exp = socket.data.user.tokenExpiresAt;
    if (exp && exp <= Date.now()) {
      socket.emit(ServerEvents.AuthExpired, {});
      throw new SyncError('AUTH_EXPIRED', 'Access token expired; renew and retry');
    }
  }

  /** Converts every failure into a typed ack instead of an unstructured 'exception' event. */
  private async handle<T extends object>(fn: () => Promise<T>): Promise<Ack<T>> {
    try {
      return { ok: true, ...(await fn()) };
    } catch (err) {
      if (err instanceof SyncError) return { ok: false, error: { code: err.code, message: err.message } };
      if (err instanceof InvalidUpdateError) return { ok: false, error: { code: 'INVALID_UPDATE', message: err.message } };
      this.logger.error({ err }, 'Sync handler failed');
      return { ok: false, error: { code: 'INTERNAL', message: 'Internal error' } };
    }
  }
}

function parseDocumentId(body: unknown): string {
  const id = (body as { documentId?: unknown } | null)?.documentId;
  if (typeof id !== 'string' || !UUID.test(id)) throw new SyncError('INVALID_PAYLOAD', 'documentId must be a UUID');
  return id.toLowerCase();
}

function parseBinary(value: unknown, field: string): Uint8Array {
  if (value instanceof Uint8Array) return value; // Node Buffers are Uint8Arrays
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  throw new SyncError('INVALID_PAYLOAD', `${field} must be binary`);
}
