import type { DeviceSession } from '../entities/device-session.entity.js';

export interface SessionResponse {
  id: string;
  deviceName: string;
  platform: string;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

export function toSessionResponse(s: DeviceSession, currentSessionId: string): SessionResponse {
  return {
    id: s.id,
    deviceName: s.deviceName,
    platform: s.platform,
    ipAddress: s.ipAddress,
    createdAt: s.createdAt.toISOString(),
    lastUsedAt: s.lastUsedAt.toISOString(),
    current: s.id === currentSessionId,
  };
}
