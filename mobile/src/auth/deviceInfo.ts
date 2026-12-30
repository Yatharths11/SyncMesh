import { Platform } from 'react-native';
import type { DeviceInfo } from '../api/types';

/**
 * Shown in the session list on other devices ("iPhone · iOS 19").
 * Platform constants give us a model name on Android; iOS only exposes
 * the interface idiom without a native module, which is good enough here.
 */
export function deviceInfo(): DeviceInfo {
  if (Platform.OS === 'ios') {
    const idiom = (Platform.constants as { interfaceIdiom?: string }).interfaceIdiom;
    const kind = idiom === 'pad' ? 'iPad' : 'iPhone';
    return { deviceName: `${kind} · iOS ${Platform.Version}`, platform: 'ios' };
  }
  if (Platform.OS === 'android') {
    const c = Platform.constants as { Brand?: string; Model?: string; Release?: string };
    const model = [c.Brand, c.Model].filter(Boolean).join(' ') || 'Android phone';
    return { deviceName: `${capitalize(model)} · Android ${c.Release ?? ''}`.trim(), platform: 'android' };
  }
  return { deviceName: 'Unknown device', platform: 'other' };
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
