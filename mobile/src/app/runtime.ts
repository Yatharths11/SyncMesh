import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import type { AppServices } from '../services';
import type { AppStore } from '../store';
import { fetchDocuments, hydrateDocuments, persistDocumentCache, registerPendingDocuments } from '../store/documentsSlice';
import { networkChanged, pendingIndexLoaded } from '../store/syncSlice';

/**
 * Process-wide wiring that isn't tied to any screen: network reachability,
 * app lifecycle, and keeping the offline document cache on disk.
 */
export function startRuntime(services: AppServices, store: AppStore): () => void {
  const offNet = NetInfo.addEventListener(state => {
    // `isInternetReachable` is null while unknown; only a definite false counts.
    const available = state.isConnected !== false && state.isInternetReachable !== false;
    services.sync.setNetworkAvailable(available);
    store.dispatch(networkChanged(available));
  });

  const appState = AppState.addEventListener('change', next => {
    if (next === 'active') services.sync.reconnectIfNeeded();
    // iOS may suspend us any moment after this: get every edit onto disk.
    else void services.documents.flushAll();
  });

  let lastDocs = store.getState().documents;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const offStore = store.subscribe(() => {
    const docs = store.getState().documents;
    if (docs === lastDocs) return;
    lastDocs = docs;
    if (store.getState().auth.status !== 'signedIn') return;
    timer ??= setTimeout(() => {
      timer = null;
      void persistDocumentCache(store.getState(), services.storage).catch(() => {});
    }, 1_000);
  });

  return () => {
    offNet();
    appState.remove();
    offStore();
    if (timer) clearTimeout(timer);
  };
}

/** Runs once per sign-in (or launch with a stored session). */
export async function startAccountSession(services: AppServices, store: AppStore): Promise<void> {
  await store.dispatch(hydrateDocuments());
  store.dispatch(pendingIndexLoaded(await services.localDocs.pendingIndex()));
  services.sync.start();
  void store.dispatch(fetchDocuments({ list: 'updated' }));
  void store.dispatch(fetchDocuments({ list: 'recent' }));
}

/** Connection came back: push everything that waited for it. */
export function onConnectionRestored(services: AppServices, store: AppStore): void {
  void store.dispatch(registerPendingDocuments());
  void services.documents.drainPending();
  void store.dispatch(fetchDocuments({ list: 'updated' }));
}
