import { Platform } from 'react-native';

/**
 * Where the backend lives.
 *
 *  - iOS simulator: the Mac's localhost.
 *  - Android emulator: 10.0.2.2 is the emulator's alias for the host machine.
 *  - Physical device: set API_URL_OVERRIDE to your computer's LAN address,
 *    e.g. 'http://192.168.1.20:3000', or to the nginx gateway (:8080) when
 *    running the two-instance docker profile.
 */
const API_URL_OVERRIDE: string | null = null;

export const API_URL =
  API_URL_OVERRIDE ??
  Platform.select({ android: 'http://10.0.2.2:3000', default: 'http://localhost:3000' });

/** Custom URL scheme registered by scripts/bootstrap-native.sh. */
export const URL_SCHEME = 'syncmesh';
