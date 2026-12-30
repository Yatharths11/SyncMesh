/**
 * Control-plane events that every API instance must hear about, regardless of
 * which instance caused them. (Document content updates use per-document
 * channels instead; see sync/sync-bus.service.ts.)
 */
export type ClusterEvent =
  | { type: 'session.revoked'; userId: string; sessionId: string }
  | { type: 'document.access-changed'; documentId: string; userId: string }
  | { type: 'document.deleted'; documentId: string };

export type ClusterEventType = ClusterEvent['type'];
export type ClusterEventOf<T extends ClusterEventType> = Extract<ClusterEvent, { type: T }>;
