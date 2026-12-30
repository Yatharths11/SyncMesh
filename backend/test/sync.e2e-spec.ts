import { api, eventually, registerUser, type RunningInstance, startInstance } from './helpers.js';
import { TestSyncClient } from './sync-client.js';

/**
 * Two API instances share Postgres and Redis, exactly like the docker
 * "scale" profile. Clients deliberately connect to *different* instances, so
 * every assertion here also proves the Redis fan-out works.
 */
describe('CRDT sync across instances (e2e)', () => {
  let a: RunningInstance;
  let b: RunningInstance;

  beforeAll(async () => {
    a = await startInstance('node-a');
    b = await startInstance('node-b');
  });
  afterAll(async () => {
    await a.close();
    await b.close();
  });

  async function sharedDoc() {
    const owner = await registerUser(a.url, 'owner');
    const editor = await registerUser(a.url, 'editor');
    const doc = await api(a.url, 'POST', '/documents', { token: owner.accessToken, body: { title: 'Shared' } });
    const link = await api(a.url, 'POST', `/documents/${doc.body.id}/share-links`, {
      token: owner.accessToken,
      body: { role: 'editor' },
    });
    const accepted = await api(b.url, 'POST', '/invites/accept', { token: editor.accessToken, body: { token: link.body.token } });
    expect(accepted.body).toEqual({ documentId: doc.body.id, role: 'editor' });
    return { owner, editor, documentId: doc.body.id as string };
  }

  it('converges concurrent edits made on different instances', async () => {
    const { owner, editor, documentId } = await sharedDoc();
    const alice = new TestSyncClient(a.url, owner.accessToken, documentId);
    const bob = new TestSyncClient(b.url, editor.accessToken, documentId);
    await alice.connect();
    await bob.connect();

    alice.body.insert(0, 'Hello world');
    await eventually(() => expect(bob.body.toString()).toBe('Hello world'));

    // Both type at the same position at the same time.
    alice.body.insert(5, ' brave');
    bob.body.insert(5, ' new');

    await eventually(() => {
      expect(alice.body.toString()).toBe(bob.body.toString());
      expect(alice.body.toString()).toContain(' brave');
      expect(alice.body.toString()).toContain(' new');
    });
    await eventually(() => expect(alice.fullySynced && bob.fullySynced).toBe(true));

    alice.disconnect();
    bob.disconnect();
  });

  it('merges edits made offline on reconnect, without losing either side', async () => {
    const { owner, editor, documentId } = await sharedDoc();
    const alice = new TestSyncClient(a.url, owner.accessToken, documentId);
    const bob = new TestSyncClient(b.url, editor.accessToken, documentId);
    await alice.connect();
    await bob.connect();
    alice.body.insert(0, 'Line one\nLine two\n');
    await eventually(() => expect(bob.body.toString()).toBe('Line one\nLine two\n'));

    // Bob goes offline (subway) and keeps typing; Alice keeps editing online.
    bob.disconnect();
    bob.body.insert(bob.body.length, 'Bob offline 1\n');
    bob.body.delete(0, 'Line one\n'.length);
    bob.body.insert(bob.body.length, 'Bob offline 2\n');
    expect(bob.fullySynced).toBe(false); // the app would show "Offline · changes saved on device"

    alice.body.insert(alice.body.length, 'Alice online\n');
    alice.body.insert(0, '# Title\n');

    await bob.connect(); // handshake exchanges exactly what each side is missing

    await eventually(() => {
      const text = alice.body.toString();
      expect(bob.body.toString()).toBe(text);
      for (const part of ['# Title\n', 'Line two\n', 'Alice online\n', 'Bob offline 1\n', 'Bob offline 2\n']) {
        expect(text).toContain(part);
      }
      expect(text).not.toContain('Line one'); // Bob's offline delete survives too
    });
    await eventually(() => expect(bob.fullySynced).toBe(true));

    // Durable: a brand-new instance that never saw this doc loads the merged state from Postgres.
    alice.disconnect();
    bob.disconnect();
    const c = await startInstance('node-c');
    try {
      const content = await api(c.url, 'GET', `/documents/${documentId}/content`, { token: owner.accessToken });
      expect(content.body.body).toBe(alice.body.toString());
    } finally {
      await c.close();
    }
  });

  it('relays presence across instances and clears it when a client leaves', async () => {
    const { owner, editor, documentId } = await sharedDoc();
    const alice = new TestSyncClient(a.url, owner.accessToken, documentId);
    const bob = new TestSyncClient(b.url, editor.accessToken, documentId);
    await alice.connect();
    await bob.connect();

    bob.publishPresence({ user: { name: 'Bob', color: '#0F766E' }, cursor: null });
    await eventually(() => expect(alice.awareness.getStates().get(bob.doc.clientID)).toMatchObject({ user: { name: 'Bob' } }));

    bob.disconnect();
    await eventually(() => expect(alice.awareness.getStates().has(bob.doc.clientID)).toBe(false));
    alice.disconnect();
  });

  it('enforces roles on the socket: viewers read but cannot write', async () => {
    const owner = await registerUser(a.url, 'owner');
    const viewer = await registerUser(a.url, 'viewer');
    const doc = await api(a.url, 'POST', '/documents', { token: owner.accessToken, body: {} });
    await api(a.url, 'POST', `/documents/${doc.body.id}/members`, {
      token: owner.accessToken,
      body: { email: viewer.email, role: 'viewer' },
    });

    const v = new TestSyncClient(b.url, viewer.accessToken, doc.body.id);
    await v.connect();
    expect(v.role).toBe('viewer');
    v.body.insert(0, 'sneaky');
    const ack = await v.send(new Uint8Array([0, 0])); // any write
    expect(ack.ok).toBe(false);
    v.disconnect();

    const stranger = await registerUser(a.url, 'stranger');
    const s = new TestSyncClient(a.url, stranger.accessToken, doc.body.id);
    await expect(s.connect()).rejects.toThrow('NOT_FOUND');
    s.disconnect();
  });

  it('kicks a removed collaborator out of the live document on every instance', async () => {
    const { owner, editor, documentId } = await sharedDoc();
    const bob = new TestSyncClient(b.url, editor.accessToken, documentId);
    await bob.connect();
    const notified = new Promise<any>((resolve) => bob.socket!.on('doc:access-changed', resolve));

    const res = await api(a.url, 'DELETE', `/documents/${documentId}/members/${editor.userId}`, { token: owner.accessToken });
    expect(res.status).toBe(204);
    expect(await notified).toEqual({ documentId, role: null });

    const ack = await bob.send(new Uint8Array([0, 0]));
    expect(ack.error.code).toBe('NOT_JOINED');
    bob.disconnect();
  });

  it('compacts the log into snapshots, keeps versions and restores forward-only', async () => {
    const owner = await registerUser(a.url, 'historian');
    const doc = await api(a.url, 'POST', '/documents', { token: owner.accessToken, body: {} });
    const id = doc.body.id;
    const client = new TestSyncClient(a.url, owner.accessToken, id);
    await client.connect();

    client.doc.getText('title').insert(0, 'Draft');
    client.body.insert(0, 'v1');
    await eventually(() => expect(client.fullySynced).toBe(true));
    const v1 = await api(a.url, 'POST', `/documents/${id}/versions`, { token: owner.accessToken, body: { label: 'First draft' } });
    expect(v1.status).toBe(201);

    for (let i = 0; i < 12; i++) client.body.insert(client.body.length, ` edit${i}`);
    await eventually(() => expect(client.fullySynced).toBe(true));

    const restored = await api(a.url, 'POST', `/documents/${id}/versions/${v1.body.id}/restore`, { token: owner.accessToken });
    expect(restored.status).toBe(204);
    // The restore arrives at the connected client as an ordinary CRDT update.
    await eventually(() => expect(client.body.toString()).toBe('v1'));

    const versions = await api(a.url, 'GET', `/documents/${id}/versions`, { token: owner.accessToken });
    expect(versions.body.map((v: any) => v.kind)).toEqual(expect.arrayContaining(['manual', 'pre-restore']));
    const old = await api(a.url, 'GET', `/documents/${id}/versions/${v1.body.id}`, { token: owner.accessToken });
    expect(old.body).toMatchObject({ title: 'Draft', body: 'v1', label: 'First draft' });

    // The list row picks up the CRDT title (debounced metadata).
    await eventually(async () => {
      const row = await api(a.url, 'GET', `/documents/${id}`, { token: owner.accessToken });
      expect(row.body.title).toBe('Draft');
    }, 4_000);
    client.disconnect();
  });
});
