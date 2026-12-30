import * as Y from 'yjs';
import { Outbox } from '../../src/sync/Outbox';

function edits(n: number) {
  const doc = new Y.Doc();
  const updates: Uint8Array[] = [];
  doc.on('update', (u: Uint8Array) => updates.push(u));
  for (let i = 0; i < n; i++) doc.getText('body').insert(i, String(i % 10));
  return { doc, updates };
}

describe('Outbox', () => {
  it('only forgets entries the server acknowledged', () => {
    const { updates } = edits(3);
    const box = new Outbox();
    updates.forEach(u => box.add(u));
    const batch = box.takeUnsent()!;
    expect(batch.ids).toHaveLength(3);
    expect(box.takeUnsent()).toBeNull(); // all in flight

    box.releaseInFlight(batch.ids); // send failed
    const retry = box.takeUnsent()!;
    box.ack(retry.ids.slice(0, 2));
    expect(box.pendingEdits).toBe(1);
  });

  it('compacts idle entries losslessly and keeps the edit count', () => {
    const { doc, updates } = edits(100);
    const box = new Outbox();
    updates.forEach(u => box.add(u));
    box.compact();
    expect(box.size).toBe(1);
    expect(box.pendingEdits).toBe(100);
    const replica = new Y.Doc();
    Y.applyUpdate(replica, box.takeUnsent()!.update);
    expect(replica.getText('body').toString()).toBe(doc.getText('body').toString());
  });

  it('never merges away an entry that is on the wire', () => {
    const { updates } = edits(3);
    const box = new Outbox();
    const first = box.add(updates[0]);
    box.markInFlight([first]);
    box.add(updates[1]);
    box.add(updates[2]);
    box.compact();
    expect(box.ids()).toContain(first);
    box.ack([first]);
    expect(box.pendingEdits).toBe(2);
  });

  it('round-trips through JSON', () => {
    const { updates } = edits(2);
    const box = new Outbox();
    updates.forEach(u => box.add(u));
    const restored = Outbox.fromJSON(JSON.parse(JSON.stringify(box.toJSON())));
    expect(restored.ids()).toEqual(box.ids());
    expect(restored.add(updates[0])).toBe(3);
  });
});
