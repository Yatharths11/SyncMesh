import * as Keychain from 'react-native-keychain';
import type { SecureTokenStore } from './secureTokenStore';

const SERVICE = 'syncmesh.refresh-token';

/**
 * iOS Keychain / Android Keystore-backed storage. "This device only" keeps the
 * token out of iCloud Keychain backups, so it can't be restored onto another
 * phone; that matters because the token is bound to this device's session.
 */
export const keychainTokenStore: SecureTokenStore = {
  async load() {
    const entry = await Keychain.getGenericPassword({ service: SERVICE });
    return entry ? entry.password : null;
  },
  async save(refreshToken) {
    const ok = await Keychain.setGenericPassword('syncmesh', refreshToken, {
      service: SERVICE,
      accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
    if (!ok) throw new Error('Could not save credentials to the keychain');
  },
  async clear() {
    await Keychain.resetGenericPassword({ service: SERVICE });
  },
};
