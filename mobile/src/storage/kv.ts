/**
 * The small key-value surface the app needs from on-device storage.
 * Production uses AsyncStorage (SQLite-backed); tests use MemoryStore, so
 * every persistence path is exercised without a device.
 */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  getMany(keys: string[]): Promise<Record<string, string | null>>;
  /** Writes all entries together. Used where two keys must never disagree. */
  setMany(entries: Record<string, string>): Promise<void>;
  removeMany(keys: string[]): Promise<void>;
  getAllKeys(): Promise<string[]>;
}

export class MemoryStore implements KeyValueStore {
  private readonly data = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.data.get(key) ?? null;
  }
  async setItem(key: string, value: string): Promise<void> {
    this.data.set(key, value);
  }
  async removeItem(key: string): Promise<void> {
    this.data.delete(key);
  }
  async getMany(keys: string[]): Promise<Record<string, string | null>> {
    return Object.fromEntries(keys.map(k => [k, this.data.get(k) ?? null]));
  }
  async setMany(entries: Record<string, string>): Promise<void> {
    for (const [k, v] of Object.entries(entries)) this.data.set(k, v);
  }
  async removeMany(keys: string[]): Promise<void> {
    for (const k of keys) this.data.delete(k);
  }
  async getAllKeys(): Promise<string[]> {
    return [...this.data.keys()];
  }
  /** Test helper. */
  clear(): void {
    this.data.clear();
  }
}

/** JSON helpers that treat unreadable data as absent rather than crashing boot. */
export async function readJson<T>(store: KeyValueStore, key: string): Promise<T | null> {
  const raw = await store.getItem(key);
  if (raw == null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeJson(store: KeyValueStore, key: string, value: unknown): Promise<void> {
  return store.setItem(key, JSON.stringify(value));
}

/** Removes every key (sign-out wipes the account's local data). */
export async function clearStore(store: KeyValueStore): Promise<void> {
  await store.removeMany(await store.getAllKeys());
}
