import { ApiClient } from './api/ApiClient';
import { HttpClient } from './api/http';
import { AuthSession } from './auth/AuthSession';
import type { SecureTokenStore } from './auth/secureTokenStore';
import type { KeyValueStore } from './storage/kv';
import { DocumentManager } from './sync/DocumentManager';
import { DocumentRegistrar } from './sync/DocumentRegistrar';
import type { DocumentSyncState } from './sync/DocumentSync';
import { LocalDocumentStore } from './sync/LocalDocumentStore';
import { SyncClient } from './sync/SyncClient';
import type { ConnectionState } from './sync/transport';

/**
 * Everything stateful outside Redux, built once at launch. Redux holds what
 * the UI renders; these objects hold what must not be in Redux: sockets,
 * Y.Docs, credentials. Thunks reach them through the thunk `extra` argument,
 * so screens never import singletons directly.
 */
export interface AppServices {
  http: HttpClient;
  auth: AuthSession;
  api: ApiClient;
  sync: SyncClient;
  localDocs: LocalDocumentStore;
  registrar: DocumentRegistrar;
  documents: DocumentManager;
  storage: KeyValueStore;
  preferences: KeyValueStore;
}

export interface ServiceConfig {
  apiUrl: string;
  storage: KeyValueStore;
  preferences: KeyValueStore;
  secureStore: SecureTokenStore;
  /** Late-bound callbacks into the store (which is created after the services). */
  onDocumentState: (state: DocumentSyncState) => void;
  onConnectionChange: (state: ConnectionState) => void;
  onSessionRevoked: () => void;
  fetchImpl?: typeof fetch;
}

export function createServices(config: ServiceConfig): AppServices {
  const http = new HttpClient(config.apiUrl, config.fetchImpl);
  const auth = new AuthSession(http, config.secureStore);
  const api = new ApiClient(http, auth);
  const sync = new SyncClient({
    url: config.apiUrl,
    getAccessToken: opts => auth.getAccessToken(opts),
    onSessionRevoked: config.onSessionRevoked,
    onConnectionChange: config.onConnectionChange,
  });
  const localDocs = new LocalDocumentStore(config.storage);
  const registrar = new DocumentRegistrar(config.storage, api);
  const documents = new DocumentManager({
    transport: sync,
    store: localDocs,
    registrar,
    onState: config.onDocumentState,
  });
  return {
    http,
    auth,
    api,
    sync,
    localDocs,
    registrar,
    documents,
    storage: config.storage,
    preferences: config.preferences,
  };
}
