/**
 * Wire types of the REST API. Mirrors the backend DTOs
 * (backend/src/<module>/dto/*.response.ts).
 */
import type { DocumentRole } from '../sync/protocol';

export type { DocumentRole };
export type InviteRole = Exclude<DocumentRole, 'owner'>;
export type Platform = 'ios' | 'android' | 'web' | 'other';

export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarColor: string;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  displayName: string;
  avatarColor: string;
}

export interface TokenPair {
  accessToken: string;
  /** Seconds. */
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

export interface AuthResult {
  user: User;
  sessionId: string;
  tokens: TokenPair;
}

export interface DeviceInfo {
  deviceName?: string;
  platform?: Platform;
}

export interface SessionInfo {
  id: string;
  deviceName: string;
  platform: Platform | string;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

export interface DocumentSummary {
  id: string;
  title: string;
  preview: string;
  role: DocumentRole;
  owner: PublicUser;
  members: Array<PublicUser & { role: DocumentRole }>;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string | null;
}

export interface DocumentPage {
  items: DocumentSummary[];
  nextCursor: string | null;
}

export interface Member extends PublicUser {
  email: string;
  role: DocumentRole;
  joinedAt: string;
}

export interface ShareLink {
  id: string;
  role: InviteRole;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  maxUses: number | null;
  useCount: number;
}

export interface CreatedShareLink extends ShareLink {
  /** Shown once; the server keeps only a hash. */
  token: string;
  url: string;
}

export interface InvitePreview {
  documentId: string;
  title: string;
  role: InviteRole;
  invitedBy: PublicUser;
  existingRole: DocumentRole | null;
}

export interface InviteAccepted {
  documentId: string;
  role: DocumentRole;
}

export type VersionKind = 'auto' | 'manual' | 'pre-restore';

export interface VersionSummary {
  id: string;
  kind: VersionKind;
  label: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface VersionDetail extends VersionSummary {
  title: string;
  body: string;
}

/** The server's error envelope (AllExceptionsFilter). */
export interface ErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
  requestId?: string;
}
