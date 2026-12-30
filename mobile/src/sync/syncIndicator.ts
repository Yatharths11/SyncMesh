import { formatRelativeTime } from '../utils/time';
import type { DocumentSyncState } from './DocumentSync';

export type IndicatorTone = 'synced' | 'syncing' | 'offline' | 'merged' | 'attention';

export interface SyncIndicator {
  tone: IndicatorTone;
  /** Short label for the header pill. */
  label: string;
  /** One or two sentences for the detail sheet: what is safe, and where. */
  detail: string;
}

/** How long "Conflict resolved" stays up after a merge before settling to "Synced". */
export const MERGED_VISIBLE_MS = 6_000;

const edits = (n: number) => `${n} ${n === 1 ? 'edit' : 'edits'}`;

/**
 * Turns raw sync state into what the user sees. Pure, so every state
 * transition is unit-tested.
 *
 * It never claims more than is true. "Synced" means the server acknowledged
 * every local edit after storing it durably, not merely that a socket is open.
 */
export function deriveIndicator(
  state: DocumentSyncState | undefined,
  now: number = Date.now(),
): SyncIndicator {
  if (!state) return { tone: 'syncing', label: 'Opening…', detail: 'Loading this document.' };
  const pending = state.pendingEdits;
  const onDevice = state.savedLocally
    ? 'saved on this device'
    : 'being written to this device';

  switch (state.problem) {
    case 'read-only':
      return {
        tone: 'attention',
        label: "Can't save",
        detail: `You now have view-only access, so ${edits(pending)} made here can't be saved. They are still on this device.`,
      };
    case 'unavailable':
      return {
        tone: 'attention',
        label: 'Unavailable',
        detail: 'This document was deleted, or you no longer have access to it.',
      };
    case 'rejected':
      return {
        tone: 'attention',
        label: 'Sync error',
        detail: `The server rejected a change. Your text is ${onDevice}.`,
      };
  }

  const connection = state.connection;
  if (connection === 'offline') {
    return pending > 0
      ? {
          tone: 'offline',
          label: `Offline · ${pending} queued`,
          detail: `${edits(pending)} ${onDevice}. They will sync automatically when you're back online.`,
        }
      : {
          tone: 'offline',
          label: 'Offline',
          detail: lastSynced(state, now, 'Everything was synced') +
            ' New edits will be kept on this device until you reconnect.',
        };
  }
  if (connection === 'connecting' || !state.joined) {
    return {
      tone: 'syncing',
      label: connection === 'connecting' ? 'Connecting…' : 'Syncing…',
      detail:
        pending > 0
          ? `${edits(pending)} ${onDevice}, waiting for the server.`
          : 'Fetching the latest changes.',
    };
  }
  if (pending > 0) {
    return {
      tone: 'syncing',
      label: 'Syncing…',
      detail: `Sending ${edits(pending)} to the server.`,
    };
  }
  if (state.lastMergedAt !== null && now - state.lastMergedAt < MERGED_VISIBLE_MS) {
    return {
      tone: 'merged',
      label: 'Conflict resolved',
      detail:
        'Your offline edits were merged with changes made elsewhere. Both sets of changes were kept.',
    };
  }
  return {
    tone: 'synced',
    label: 'Synced',
    detail: lastSynced(state, now, 'All edits saved to the server'),
  };
}

function lastSynced(state: DocumentSyncState, now: number, prefix: string): string {
  return state.lastSyncedAt
    ? `${prefix} ${formatRelativeTime(state.lastSyncedAt, now)}.`
    : `${prefix}.`;
}
