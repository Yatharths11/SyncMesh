import { combineReducers, configureStore } from '@reduxjs/toolkit';
import type { AppServices } from '../services';
import auth from './authSlice';
import documents from './documentsSlice';
import settings from './settingsSlice';
import sync from './syncSlice';

const rootReducer = combineReducers({ auth, documents, sync, settings });

export type RootState = ReturnType<typeof rootReducer>;

export function createAppStore(services: AppServices, preloadedState?: Partial<RootState>) {
  return configureStore({
    reducer: rootReducer,
    preloadedState,
    middleware: getDefault =>
      getDefault({
        thunk: { extraArgument: services },
        // Sync state carries plain numbers and strings only; keep the check on.
        serializableCheck: true,
      }),
  });
}

export type AppStore = ReturnType<typeof createAppStore>;
export type AppDispatch = AppStore['dispatch'];
