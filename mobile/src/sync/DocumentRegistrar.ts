import type { ApiClient } from '../api/ApiClient';
import { type KeyValueStore, readJson, writeJson } from '../storage/kv';

const KEY = 'docs:pending-create';

interface PendingCreate {
  title: string;
  createdAt: string;
}

/**
 * Documents created on this device that the server doesn't know about yet.
 *
 * Creating a document never waits for the network: the app picks the UUID,
 * the editor opens at once, and the server row is created on the next
 * connection. POST /documents with a client-chosen id is idempotent, so a
 * create that is retried after a lost response is harmless. Sync waits for
 * registration because the server only accepts joins to documents it knows.
 */
export class DocumentRegistrar {
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly kv: KeyValueStore,
    private readonly api: Pick<ApiClient, 'createDocument'>,
  ) {}

  add(id: string, title: string): Promise<void> {
    return this.mutate(all => {
      all[id] = { title, createdAt: new Date().toISOString() };
    });
  }

  async isPending(id: string): Promise<boolean> {
    return id in (await this.all());
  }

  async pendingIds(): Promise<string[]> {
    return Object.keys(await this.all());
  }

  /** Creates the server row if needed. Throws (NetworkError...) if it can't yet. */
  async ensureRegistered(id: string): Promise<void> {
    const pending = (await this.all())[id];
    if (!pending) return;
    await this.api.createDocument({ id, title: pending.title || undefined });
    await this.forget(id);
  }

  forget(id: string): Promise<void> {
    return this.mutate(all => {
      delete all[id];
    });
  }

  private async all(): Promise<Record<string, PendingCreate>> {
    return (await readJson<Record<string, PendingCreate>>(this.kv, KEY)) ?? {};
  }

  private mutate(fn: (all: Record<string, PendingCreate>) => void): Promise<void> {
    const run = this.chain.then(async () => {
      const all = await this.all();
      fn(all);
      await writeJson(this.kv, KEY, all);
    });
    this.chain = run.catch(() => undefined);
    return run;
  }
}
