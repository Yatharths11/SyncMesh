/**
 * The realtime wire protocol (Socket.io namespace `/sync`).
 * Mirrored by mobile/src/sync/protocol.ts. Binary fields travel as Socket.io
 * binary attachments (no base64).
 *
 * Handshake for one document (a Yjs "sync step 1/2" over Socket.io):
 *
 *   client                                   server
 *     | doc:join {documentId, stateVector}  ->  |   SV = "what I already have"
 *     | <- ack {update, stateVector, role}       |   update = what the client lacks
 *     | doc:update {documentId, update}     ->  |   client sends what *server* lacks,
 *     | <- ack {stateVector}                     |   i.e. everything edited offline
 *
 * After that both sides stream incremental updates. Because the handshake is
 * a pure state-vector diff, it is correct no matter how long the client was
 * offline or how many edits happened on either side meanwhile.
 */

export const ClientEvents = {
  Join: 'doc:join',
  Leave: 'doc:leave',
  Update: 'doc:update',
  Awareness: 'awareness:update',
  RenewAuth: 'auth:renew',
} as const;

export const ServerEvents = {
  Update: 'doc:update',
  Awareness: 'awareness:update',
  AccessChanged: 'doc:access-changed',
  Deleted: 'doc:deleted',
  SessionRevoked: 'session:revoked',
  AuthExpired: 'auth:expired',
} as const;

export type SyncErrorCode =
  | 'UNAUTHORIZED'
  | 'AUTH_EXPIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'NOT_JOINED'
  | 'INVALID_PAYLOAD'
  | 'INVALID_UPDATE'
  | 'INTERNAL';

export type Ack<T> = ({ ok: true } & T) | { ok: false; error: { code: SyncErrorCode; message: string } };

export interface JoinRequest {
  documentId: string;
  stateVector: Uint8Array;
}
export type JoinAck = Ack<{
  role: 'owner' | 'editor' | 'viewer';
  /** Everything the client is missing. */
  update: Uint8Array;
  /** Server's state vector, so the client can compute what the server is missing. */
  stateVector: Uint8Array;
  /** Current presence of other participants, if any. */
  awareness: Uint8Array | null;
}>;

export interface UpdateRequest {
  documentId: string;
  update: Uint8Array;
}
/** stateVector = server SV after the update was durably stored. */
export type UpdateAck = Ack<{ stateVector: Uint8Array }>;

export interface AwarenessRequest {
  documentId: string;
  update: Uint8Array;
}

/** Upper bound for a single update (a whole offline backlog is sent as one merged update). */
export const MAX_UPDATE_BYTES = 4_000_000;
