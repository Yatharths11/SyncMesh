import { keychainTokenStore } from '../auth/keychainTokenStore';
import { API_URL } from '../config';
import { type AppServices, createServices } from '../services';
import { appStorage, preferenceStorage } from '../storage/appStorage';
import { type AppStore, createAppStore } from '../store';
import { sessionEnded } from '../store/authSlice';
import { connectionChanged, documentStateChanged } from '../store/syncSlice';
import { onConnectionRestored } from './runtime';

/**
 * Builds the object graph once per process. Services are created first with
 * late-bound callbacks into the store, then the store with the services as
 * its thunk argument.
 */
export function bootstrap(): { services: AppServices; store: AppStore } {
  let store: AppStore | null = null;
  const services = createServices({
    apiUrl: API_URL,
    storage: appStorage,
    preferences: preferenceStorage,
    secureStore: keychainTokenStore,
    onDocumentState: state => store?.dispatch(documentStateChanged(state)),
    onConnectionChange: state => {
      store?.dispatch(connectionChanged(state));
      if (state === 'online' && store) onConnectionRestored(services, store);
    },
    onSessionRevoked: () => {
      void services.auth.handleRevoked();
    },
  });
  store = createAppStore(services);
  const s = store;
  // Any path that ends the session (revoked, refresh rejected) lands here.
  services.auth.onSignedOut(reason => {
    if (reason !== 'user') void s.dispatch(sessionEnded(reason));
  });
  return { services, store };
}
