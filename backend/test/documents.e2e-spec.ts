import { api, registerUser, type RunningInstance, startInstance } from './helpers.js';

describe('documents (e2e)', () => {
  let node: RunningInstance;

  beforeAll(async () => {
    node = await startInstance('docs-test');
  });
  afterAll(() => node.close());

  it('accepts client-generated ids idempotently, and only for their owner', async () => {
    const ada = await registerUser(node.url, 'ada');
    const eve = await registerUser(node.url, 'eve');
    const id = crypto.randomUUID();

    const first = await api(node.url, 'POST', '/documents', { token: ada.accessToken, body: { id, title: 'Offline doc' } });
    expect(first.status).toBe(201);
    const retry = await api(node.url, 'POST', '/documents', { token: ada.accessToken, body: { id } });
    expect(retry.status).toBe(200);
    expect(retry.body.title).toBe('Offline doc');

    const hijack = await api(node.url, 'POST', '/documents', { token: eve.accessToken, body: { id } });
    expect(hijack.status).toBe(409);
    const peek = await api(node.url, 'GET', `/documents/${id}`, { token: eve.accessToken });
    expect(peek.status).toBe(404); // not 403: existence isn't leaked
  });

  it('paginates without gaps or duplicates, searches titles and tracks recents', async () => {
    const u = await registerUser(node.url, 'pager');
    const titles = Array.from({ length: 7 }, (_, i) => `Note ${i}`);
    // Fired concurrently so several rows share the same millisecond.
    await Promise.all(titles.map((title) => api(node.url, 'POST', '/documents', { token: u.accessToken, body: { title } })));

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: any = await api(node.url, 'GET', `/documents?limit=2${cursor ? `&cursor=${cursor}` : ''}`, { token: u.accessToken });
      seen.push(...page.body.items.map((d: any) => d.title));
      cursor = page.body.nextCursor;
    } while (cursor);
    expect(seen.sort()).toEqual([...titles].sort());

    const search = await api(node.url, 'GET', '/documents?q=note%203', { token: u.accessToken });
    expect(search.body.items.map((d: any) => d.title)).toEqual(['Note 3']);

    const target = (await api(node.url, 'GET', '/documents?q=Note%205', { token: u.accessToken })).body.items[0];
    await api(node.url, 'POST', `/documents/${target.id}/open`, { token: u.accessToken });
    const recent = await api(node.url, 'GET', '/documents?sort=recent&limit=1', { token: u.accessToken });
    expect(recent.body.items[0].id).toBe(target.id);
  });

  it('lets only the owner delete, and hides deleted documents', async () => {
    const owner = await registerUser(node.url, 'owner');
    const editor = await registerUser(node.url, 'editor');
    const doc = await api(node.url, 'POST', '/documents', { token: owner.accessToken, body: { title: 'Temp' } });
    await api(node.url, 'POST', `/documents/${doc.body.id}/members`, {
      token: owner.accessToken,
      body: { email: editor.email, role: 'editor' },
    });

    expect((await api(node.url, 'DELETE', `/documents/${doc.body.id}`, { token: editor.accessToken })).status).toBe(403);
    expect((await api(node.url, 'DELETE', `/documents/${doc.body.id}`, { token: owner.accessToken })).status).toBe(204);
    expect((await api(node.url, 'GET', `/documents/${doc.body.id}`, { token: editor.accessToken })).status).toBe(404);
  });
});
