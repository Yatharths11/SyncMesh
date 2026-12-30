import type { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';

/** What each client publishes through Yjs awareness. */
export interface PresenceState {
  user: { id: string; name: string; color: string };
  /** Relative positions survive concurrent edits (an index wouldn't). */
  cursor: { anchor: unknown; head: unknown } | null;
}

export interface RemoteCursor {
  clientId: number;
  userId: string;
  name: string;
  color: string;
  anchor: number;
  head: number;
}

export interface Collaborator {
  userId: string;
  name: string;
  color: string;
}

export function encodeCursor(ytext: Y.Text, anchor: number, head: number): PresenceState['cursor'] {
  return {
    anchor: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(ytext, anchor)),
    head: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(ytext, head)),
  };
}

/** Other people's cursors in `ytext`, as indices into its current content. */
export function remoteCursors(awareness: Awareness, ytext: Y.Text): RemoteCursor[] {
  const doc = ytext.doc;
  if (!doc) return [];
  const result: RemoteCursor[] = [];
  awareness.getStates().forEach((raw, clientId) => {
    if (clientId === doc.clientID) return;
    const state = raw as Partial<PresenceState>;
    if (!state.user || !state.cursor) return;
    const anchor = toIndex(state.cursor.anchor, ytext);
    const head = toIndex(state.cursor.head, ytext);
    if (anchor === null || head === null) return;
    result.push({ clientId, userId: state.user.id, name: state.user.name, color: state.user.color, anchor, head });
  });
  return result;
}

/** Everyone here except me, one entry per person (not per device). */
export function collaborators(awareness: Awareness, selfUserId: string): Collaborator[] {
  const byUser = new Map<string, Collaborator>();
  awareness.getStates().forEach(raw => {
    const state = raw as Partial<PresenceState>;
    if (!state.user || state.user.id === selfUserId) return;
    byUser.set(state.user.id, { userId: state.user.id, name: state.user.name, color: state.user.color });
  });
  return [...byUser.values()];
}

function toIndex(json: unknown, ytext: Y.Text): number | null {
  try {
    const rel = Y.createRelativePositionFromJSON(json);
    const abs = Y.createAbsolutePositionFromRelativePosition(rel, ytext.doc!);
    return abs && abs.type === ytext ? abs.index : null;
  } catch {
    return null;
  }
}
