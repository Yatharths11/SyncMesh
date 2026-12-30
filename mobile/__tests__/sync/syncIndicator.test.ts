import type { DocumentSyncState } from '../../src/sync/DocumentSync';
import { deriveIndicator, MERGED_VISIBLE_MS } from '../../src/sync/syncIndicator';

const NOW = 1_800_000_000_000;
const base: DocumentSyncState = {
  documentId: 'd',
  connection: 'online',
  joined: true,
  role: 'editor',
  pendingEdits: 0,
  savedLocally: true,
  lastSyncedAt: NOW - 1_000,
  lastMergedAt: null,
  problem: null,
};
const derive = (patch: Partial<DocumentSyncState>) => deriveIndicator({ ...base, ...patch }, NOW);

describe('deriveIndicator', () => {
  it('says Synced only when joined and nothing is pending', () => {
    expect(derive({}).tone).toBe('synced');
    expect(derive({ pendingEdits: 2 }).tone).toBe('syncing');
    expect(derive({ joined: false }).tone).toBe('syncing');
  });

  it('reports queued edits while offline, and whether they are on disk yet', () => {
    const off = derive({ connection: 'offline', joined: false, pendingEdits: 3 });
    expect(off.tone).toBe('offline');
    expect(off.label).toBe('Offline · 3 queued');
    expect(off.detail).toContain('saved on this device');
    expect(derive({ connection: 'offline', pendingEdits: 1, savedLocally: false }).detail).toContain(
      'being written to this device',
    );
    expect(derive({ connection: 'offline', joined: false }).label).toBe('Offline');
  });

  it('shows Conflict resolved briefly after an offline merge', () => {
    expect(derive({ lastMergedAt: NOW - 1_000 }).tone).toBe('merged');
    expect(derive({ lastMergedAt: NOW - MERGED_VISIBLE_MS - 1 }).tone).toBe('synced');
    // Never while edits are still unsent: "resolved" would be premature.
    expect(derive({ lastMergedAt: NOW - 1_000, pendingEdits: 1 }).tone).toBe('syncing');
  });

  it('puts problems ahead of everything else', () => {
    expect(derive({ problem: 'read-only', pendingEdits: 4 }).label).toBe("Can't save");
    expect(derive({ problem: 'unavailable', connection: 'offline' }).tone).toBe('attention');
  });
});
