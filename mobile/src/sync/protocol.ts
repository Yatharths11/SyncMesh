/**
 * The realtime wire protocol. Mirror of backend/src/sync/sync.protocol.ts;
 * keep the two in step. Binary fields travel as Socket.io binary attachments.
 *
 *   client                                   server
 *     | doc:join {documentId, stateVector}  ->  |   "this is what I have"
 *     | <- ack {update, stateVector, role}       |   update = what I lack
 *     | doc:update {documentId, update}     ->  |   what the server lacks,
 *     | <- ack {stateVector}                     |   i.e. my offline edits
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

export type DocumentRole = 'owner' | 'editor' | 'viewer';

export type SyncErrorCode =
  | 'UNAUTHORIZED'
  | 'AUTH_EXPIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'NOT_JOINED'
  | 'INVALID_PAYLOAD'
  | 'INVALID_UPDATE'
  | 'INTERNAL'
  /** Client-side only: no ack arrived in time (connection likely dead). */
  | 'TIMEOUT';

export type Ack<T> =
  | ({ ok: true } & T)
  | { ok: false; error: { code: SyncErrorCode; message: string } };

export interface JoinResult {
  role: DocumentRole;
  /** Everything the client is missing. */
  update: Uint8Array;
  /** Server state vector, to compute what the server is missing. */
  stateVector: Uint8Array;
  /** Presence of the people already there. */
  awareness: Uint8Array | null;
}
export type JoinAck = Ack<JoinResult>;

/** stateVector = server state vector after the update was durably stored. */
export interface UpdateResult {
  stateVector: Uint8Array;
}
export type UpdateAck = Ack<UpdateResult>;

export const MAX_UPDATE_BYTES = 4_000_000;
