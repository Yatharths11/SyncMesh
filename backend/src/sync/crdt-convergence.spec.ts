import * as Y from 'yjs';

/**
 * Property test for the guarantee the whole system leans on: replicas that
 * receive the same *set* of updates converge, whatever the order and even
 * with duplicates. That's what lets the server persist in any order, Redis
 * deliver at-most-once, and offline clients replay late.
 */

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

describe('CRDT convergence', () => {
  it.each(Array.from({ length: 25 }, (_, i) => i + 1))(
    'replicas converge regardless of delivery order (seed %i)',
    (seed) => {
      const rand = mulberry32(seed);
      const writers = Array.from({ length: 3 }, () => new Y.Doc());
      const log: Uint8Array[] = [];
      writers.forEach((d) => d.on('update', (u: Uint8Array) => log.push(u)));

      // Each writer edits its own (partially synced) replica: a mix of
      // concurrent inserts and deletes, with occasional partial syncs.
      for (let step = 0; step < 60; step++) {
        const doc = writers[Math.floor(rand() * writers.length)];
        const text = doc.getText('body');
        if (text.length > 0 && rand() < 0.3) {
          const at = Math.floor(rand() * text.length);
          text.delete(at, Math.min(1 + Math.floor(rand() * 3), text.length - at));
        } else {
          text.insert(Math.floor(rand() * (text.length + 1)), String.fromCharCode(97 + Math.floor(rand() * 26)));
        }
        if (rand() < 0.2) {
          const peer = writers[Math.floor(rand() * writers.length)];
          Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc), 'sync');
        }
      }

      // Fresh replicas receive the full log in different orders, with duplicates.
      const replicas = Array.from({ length: 4 }, () => {
        const r = new Y.Doc();
        const delivery = shuffle([...log, ...log.slice(0, 10)], rand);
        for (const u of delivery) Y.applyUpdate(r, u);
        return r.getText('body').toString();
      });

      // ...and a merged-snapshot replica (what the server's compaction produces).
      const snapshot = new Y.Doc();
      Y.applyUpdate(snapshot, Y.mergeUpdates(shuffle(log, rand)));

      const expected = replicas[0];
      for (const r of replicas) expect(r).toBe(expected);
      expect(snapshot.getText('body').toString()).toBe(expected);
    },
  );
});
