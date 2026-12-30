import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import type { KeyValueStore } from './kv';

/**
 * The app's own database. Everything that belongs to the signed-in account
 * (cached lists, Yjs documents, the outbox) lives here, so signing out can
 * wipe it in one call without touching anything else on the device.
 */
export const appStorage: KeyValueStore = createAsyncStorage('syncmesh');

/** Device-level preferences that survive sign-out (theme, last email). */
export const preferenceStorage: KeyValueStore = createAsyncStorage('syncmesh-preferences');
