import { applyTextDiff } from '../../src/sync/documentSchema';
import { DocumentSync } from '../../src/sync/DocumentSync';
import { LocalDocumentStore } from '../../src/sync/LocalDocumentStore';
import { MemoryStore } from '../../src/storage/kv';
import { eventually, FakeSyncServer, type FakeTransport } from '../support/fakeSync';

const DOC = '6f1c1a8e-3b0f-4d55-9a54-0c4f0f6d8c11';

function makeClient(server: FakeSyncServer, kv = new MemoryStore(), role?: 'editor' | 'viewer') {
  const transport = server.connect(role);
  const sync = new DocumentSync(DOC, {
    transport,
    store: new LocalDocumentStore(kv),
    sendDelayMs: 0,
    persistDelayMs: 0,
  });
  return { transport, sync, kv };
}

const body = (s: DocumentSync) => s.doc.getText('body');
const type = (s: DocumentSync, next: string) => applyTextDiff(body(s), next);

describe('DocumentSync', () => {
  const open: DocumentSync[] = [];
  async function start(c: { sync: DocumentSync; transport: FakeTransport }, online = true) {
    open.push(c.sync);
    await c.sync.open();
    if (online) c.transport.setOnline(true);
    return c;
  }
  afterEach(async () => {
    await Promise.all(open.splice(0).map(s => s.close()));
  });

  it('streams edits between online clients and clears the outbox on ack', async () => {
    const server = new FakeSyncServer();
    const a = await start(makeClient(server));
    const b = await start(makeClient(server));
    await eventually(() => a.sync.getState().joined && b.sync.getState().joined);

    type(a.sync, 'Hello');
    expect(a.sync.getState().pendingEdits).toBe(1);

    await eventually(() => body(b.sync).toString() === 'Hello');
    await eventually(() => a.sync.getState().pendingEdits === 0);
    expect(a.sync.getState().lastSyncedAt).not.toBeNull();
    expect(server.text).toBe('Hello');
  });

  it('merges edits made on two devices while both were offline', async () => {
    const server = new FakeSyncServer();
    const a = await start(makeClient(server));
    const b = await start(makeClient(server));
    type(a.sync, 'The quick fox');
    await eventually(() => body(b.sync).toString() === 'The quick fox');

    a.transport.setOnline(false);
    b.transport.setOnline(false);
    type(a.sync, 'The quick brown fox');
    type(b.sync, 'The quick fox jumps');
    expect(a.sync.getState().pendingEdits).toBeGreaterThan(0);
    expect(a.sync.getState().joined).toBe(false);

    a.transport.setOnline(true);
    await eventually(() => a.sync.getState().pendingEdits === 0);
    b.transport.setOnline(true);
    await eventually(() => b.sync.getState().pendingEdits === 0);
    await eventually(() => body(a.sync).toString() === body(b.sync).toString());

    expect(server.text).toBe('The quick brown fox jumps');
    // B came back to a document that had changed: its edits were merged.
    expect(b.sync.getState().lastMergedAt).not.toBeNull();
    expect(a.sync.getState().lastMergedAt).toBeNull();
  });

  it('syncs an offline deletion even though deletions do not move the state vector', async () => {
    const server = new FakeSyncServer();
    const a = await start(makeClient(server));
    type(a.sync, 'keep this, drop this');
    await eventually(() => server.text === 'keep this, drop this');

    a.transport.setOnline(false);
    type(a.sync, 'keep this');
    expect(a.sync.getState().pendingEdits).toBe(1);

    a.transport.setOnline(true);
    await eventually(() => a.sync.getState().pendingEdits === 0);
    expect(server.text).toBe('keep this');
  });

  it('keeps unsent edits across an app restart and replays them', async () => {
    const server = new FakeSyncServer();
    const kv = new MemoryStore();
    const first = makeClient(server, kv);
    await start(first, false);
    type(first.sync, 'written on a plane');
    await first.sync.close();
    open.splice(open.indexOf(first.sync), 1);

    const relaunched = makeClient(server, kv);
    await start(relaunched, false);
    expect(body(relaunched.sync).toString()).toBe('written on a plane');
    expect(relaunched.sync.getState().pendingEdits).toBe(1);
    expect(await new LocalDocumentStore(kv).pendingIndex()).toEqual({ [DOC]: 1 });

    relaunched.transport.setOnline(true);
    await eventually(() => relaunched.sync.getState().pendingEdits === 0);
    expect(server.text).toBe('written on a plane');
    await relaunched.sync.flush();
    expect(await new LocalDocumentStore(kv).pendingIndex()).toEqual({});
  });

  it('does not duplicate text when an ack is lost and the edit is resent', async () => {
    const server = new FakeSyncServer();
    const a = await start(makeClient(server));
    await eventually(() => a.sync.getState().joined);

    server.loseNextAck = true;
    type(a.sync, 'once');
    await eventually(() => server.updatesReceived === 1);
    expect(a.sync.getState().pendingEdits).toBe(1); // not acked, so not "safe"

    a.transport.setOnline(false);
    a.transport.setOnline(true);
    await eventually(() => a.sync.getState().pendingEdits === 0);
    expect(server.text).toBe('once');
  });

  it('sends edits typed while the join handshake is in progress', async () => {
    const server = new FakeSyncServer();
    const a = await start(makeClient(server), false);
    type(a.sync, 'offline ');
    a.transport.setOnline(true);
    type(a.sync, 'offline and racing');
    await eventually(() => a.sync.getState().pendingEdits === 0);
    expect(server.text).toBe('offline and racing');
  });

  it('flags local edits that a viewer can no longer save', async () => {
    const server = new FakeSyncServer();
    const v = await start(makeClient(server, new MemoryStore(), 'viewer'), false);
    type(v.sync, 'not allowed');
    v.transport.setOnline(true);
    await eventually(() => v.sync.getState().problem === 'read-only');
    expect(server.text).toBe('');
  });
});
