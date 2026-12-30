/**
 * The app's real sync engine against a real backend: SyncClient (Socket.io),
 * DocumentSync, the on-device store, AuthSession and ApiClient. Only storage
 * is in memory. Point the two "devices" at different backend instances to
 * prove the Redis fan-out too:
 *
 *   SYNCMESH_API_URL=http://localhost:3000 SYNCMESH_API_URL_2=http://localhost:3001 \
 *     npm run test:integration
 */
import { ApiClient } from '../../src/api/ApiClient';
import { HttpClient } from '../../src/api/http';
import type { AuthResult } from '../../src/api/types';
import { AuthSession } from '../../src/auth/AuthSession';
import { MemoryTokenStore } from '../../src/auth/secureTokenStore';
import { MemoryStore } from '../../src/storage/kv';
import { applyTextDiff } from '../../src/sync/documentSchema';
import { DocumentManager } from '../../src/sync/DocumentManager';
import { DocumentRegistrar } from '../../src/sync/DocumentRegistrar';
import type { DocumentSync } from '../../src/sync/DocumentSync';
import { LocalDocumentStore } from '../../src/sync/LocalDocumentStore';
import { SyncClient } from '../../src/sync/SyncClient';
import { uuidv4 } from '../../src/utils/uuid';

declare const process: { env: Record<string, string | undefined> };
const URL_1 = process.env.SYNCMESH_API_URL;
const URL_2 = process.env.SYNCMESH_API_URL_2 ?? URL_1;
const describeIf = URL_1 ? describe : describe.skip;
jest.setTimeout(30_000); // real sockets and HTTP

/** One phone: its own storage, credentials, socket and document manager. */
class Device {
  readonly storage = new MemoryStore();
  readonly http: HttpClient;
  readonly auth: AuthSession;
  readonly api: ApiClient;
  sync!: SyncClient;
  documents!: DocumentManager;
  revoked = false;

  constructor(readonly url: string, private readonly secure = new MemoryTokenStore()) {
    this.http = new HttpClient(url);
    this.auth = new AuthSession(this.http, this.secure);
    this.api = new ApiClient(this.http, this.auth);
    this.boot();
  }

  /** (Re)launch the app process, keeping what's on disk. */
  boot(): void {
    this.sync = new SyncClient({
      url: this.url,
      getAccessToken: opts => this.auth.getAccessToken(opts),
      onSessionRevoked: () => (this.revoked = true),
    });
    this.documents = new DocumentManager({
      transport: this.sync,
      store: new LocalDocumentStore(this.storage),
      registrar: new DocumentRegistrar(this.storage, this.api),
      onState: () => {},
    });
  }

  async signUp(name: string): Promise<AuthResult> {
    const email = `${name.toLowerCase()}-${uuidv4().slice(0, 8)}@example.com`;
    const result = await this.api.register({ email, password: 'integration-test-1', displayName: name });
    await this.auth.establish(result);
    return result;
  }

  goOnline(): void {
    this.sync.start();
  }

  /** Airplane mode, or the app being killed: the socket just goes away. */
  async shutDown(): Promise<void> {
    this.sync.stop();
    await this.documents.closeAll();
  }
}

const text = (s: DocumentSync) => s.doc.getText('body');
async function until(predicate: () => boolean | Promise<boolean>, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await predicate())) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise<void>(r => setTimeout(r, 25));
  }
}

describeIf('sync engine against a live backend', () => {
  const devices: Device[] = [];
  afterAll(async () => {
    await Promise.all(devices.map(d => d.shutDown()));
  });

  it('creates offline, syncs, merges concurrent offline edits, and survives a relaunch', async () => {
    const alice = new Device(URL_1!);
    const bob = new Device(URL_2!);
    devices.push(alice, bob);
    await alice.signUp('Alice');
    const bobAccount = await bob.signUp('Bob');

    // Alice creates a document before ever connecting: id chosen on device.
    const documentId = uuidv4();
    await new DocumentRegistrar(alice.storage, alice.api).add(documentId, 'Trip notes');
    const a = await alice.documents.acquire(documentId);
    applyTextDiff(text(a), 'Day 1: Lisbon');
    expect(a.getState().pendingEdits).toBe(1);

    alice.goOnline(); // registers the document, then pushes the offline edit
    await until(() => a.getState().joined && a.getState().pendingEdits === 0);
    await alice.api.addMember(documentId, bobAccount.user.email, 'editor');

    bob.goOnline();
    const b = await bob.documents.acquire(documentId);
    await until(() => text(b).toString() === 'Day 1: Lisbon');

    // Live: Alice types, Bob sees it (possibly through the other instance via Redis).
    applyTextDiff(text(a), 'Day 1: Lisbon\nDay 2: Porto');
    await until(() => text(b).toString() === 'Day 1: Lisbon\nDay 2: Porto');

    // Bob loses his connection and keeps writing; so does Alice, online.
    await bob.shutDown();
    bob.boot(); // app relaunched later, still offline
    const b2 = await bob.documents.acquire(documentId);
    expect(text(b2).toString()).toBe('Day 1: Lisbon\nDay 2: Porto'); // from disk
    applyTextDiff(text(b2), 'Day 1: Lisbon (rain)\nDay 2: Porto');
    applyTextDiff(text(a), 'Day 1: Lisbon\nDay 2: Porto\nDay 3: Coimbra');
    await until(() => a.getState().pendingEdits === 0);
    expect(b2.getState().pendingEdits).toBeGreaterThan(0);

    bob.goOnline();
    const merged = 'Day 1: Lisbon (rain)\nDay 2: Porto\nDay 3: Coimbra';
    await until(() => text(b2).toString() === merged && b2.getState().pendingEdits === 0);
    await until(() => text(a).toString() === merged);
    expect(b2.getState().lastMergedAt).not.toBeNull();

    // And the server agrees (read over plain HTTP, not the socket).
    const content = await alice.http.request<{ body: string }>('GET', `/documents/${documentId}/content`, {
      token: await alice.auth.getAccessToken(),
    });
    expect(content.body).toBe(merged);
  });

  it('drops a device the moment its session is revoked elsewhere', async () => {
    const phone = new Device(URL_1!);
    devices.push(phone);
    const account = await phone.signUp('Carol');
    phone.goOnline();
    await until(() => phone.sync.connection === 'online');

    const laptop = new Device(URL_2!);
    devices.push(laptop);
    const login = await laptop.api.login({ email: account.user.email, password: 'integration-test-1' });
    await laptop.auth.establish(login);
    await laptop.api.revokeSession(account.sessionId);

    await until(() => phone.revoked);
    expect(await phone.auth.getAccessToken({ forceRefresh: true })).toBeNull();
  });
});
