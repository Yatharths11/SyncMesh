/** Where the long-lived refresh token lives: never AsyncStorage (plain files). */
export interface SecureTokenStore {
  load(): Promise<string | null>;
  save(refreshToken: string): Promise<void>;
  clear(): Promise<void>;
}

/** For tests and the integration suite. */
export class MemoryTokenStore implements SecureTokenStore {
  constructor(private token: string | null = null) {}
  async load() {
    return this.token;
  }
  async save(token: string) {
    this.token = token;
  }
  async clear() {
    this.token = null;
  }
}
