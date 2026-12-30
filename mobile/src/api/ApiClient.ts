import type { AuthSession } from '../auth/AuthSession';
import { ApiError, type HttpClient, type HttpMethod } from './http';
import type {
  AuthResult,
  CreatedShareLink,
  DeviceInfo,
  DocumentPage,
  DocumentSummary,
  InviteAccepted,
  InvitePreview,
  InviteRole,
  Member,
  SessionInfo,
  ShareLink,
  User,
  VersionDetail,
  VersionSummary,
} from './types';

/**
 * Typed REST endpoints. Authenticated calls get a fresh access token from
 * AuthSession and retry once after a forced refresh on 401 (the token may
 * have been rejected because of clock skew or a server-side key rotation).
 */
export class ApiClient {
  constructor(
    private readonly http: HttpClient,
    private readonly auth: AuthSession,
  ) {}

  // ------------------------------------------------------------------ auth

  register(input: { email: string; password: string; displayName: string } & DeviceInfo) {
    return this.http.request<AuthResult>('POST', '/auth/register', { body: input });
  }

  login(input: { email: string; password: string } & DeviceInfo) {
    return this.http.request<AuthResult>('POST', '/auth/login', { body: input });
  }

  me() {
    return this.call<User>('GET', '/users/me');
  }

  updateProfile(displayName: string) {
    return this.call<User>('PATCH', '/users/me', { displayName });
  }

  listSessions() {
    return this.call<SessionInfo[]>('GET', '/auth/sessions');
  }

  revokeSession(id: string) {
    return this.call<void>('DELETE', `/auth/sessions/${id}`);
  }

  revokeOtherSessions() {
    return this.call<{ revoked: number }>('DELETE', '/auth/sessions');
  }

  // ------------------------------------------------------------- documents

  listDocuments(query: { q?: string; sort?: 'updated' | 'recent'; cursor?: string; limit?: number }) {
    return this.call<DocumentPage>('GET', '/documents', undefined, query);
  }

  /** Idempotent: the client picks the id, so a retried create is harmless. */
  createDocument(input: { id: string; title?: string }) {
    return this.call<DocumentSummary>('POST', '/documents', input);
  }

  getDocument(id: string) {
    return this.call<DocumentSummary>('GET', `/documents/${id}`);
  }

  markOpened(id: string) {
    return this.call<void>('POST', `/documents/${id}/open`);
  }

  deleteDocument(id: string) {
    return this.call<void>('DELETE', `/documents/${id}`);
  }

  // --------------------------------------------------------------- sharing

  listMembers(documentId: string) {
    return this.call<Member[]>('GET', `/documents/${documentId}/members`);
  }

  addMember(documentId: string, email: string, role: InviteRole) {
    return this.call<Member>('POST', `/documents/${documentId}/members`, { email, role });
  }

  updateMember(documentId: string, userId: string, role: InviteRole) {
    return this.call<void>('PATCH', `/documents/${documentId}/members/${userId}`, { role });
  }

  removeMember(documentId: string, userId: string) {
    return this.call<void>('DELETE', `/documents/${documentId}/members/${userId}`);
  }

  listShareLinks(documentId: string) {
    return this.call<ShareLink[]>('GET', `/documents/${documentId}/share-links`);
  }

  createShareLink(documentId: string, input: { role: InviteRole; expiresInHours?: number; maxUses?: number }) {
    return this.call<CreatedShareLink>('POST', `/documents/${documentId}/share-links`, input);
  }

  revokeShareLink(documentId: string, linkId: string) {
    return this.call<void>('DELETE', `/documents/${documentId}/share-links/${linkId}`);
  }

  previewInvite(token: string) {
    return this.call<InvitePreview>('POST', '/invites/preview', { token });
  }

  acceptInvite(token: string) {
    return this.call<InviteAccepted>('POST', '/invites/accept', { token });
  }

  // --------------------------------------------------------------- history

  listVersions(documentId: string) {
    return this.call<VersionSummary[]>('GET', `/documents/${documentId}/versions`);
  }

  getVersion(documentId: string, versionId: string) {
    return this.call<VersionDetail>('GET', `/documents/${documentId}/versions/${versionId}`);
  }

  createVersion(documentId: string, label?: string) {
    return this.call<VersionSummary>('POST', `/documents/${documentId}/versions`, label ? { label } : {});
  }

  restoreVersion(documentId: string, versionId: string) {
    return this.call<void>('POST', `/documents/${documentId}/versions/${versionId}/restore`);
  }

  // -------------------------------------------------------------- internal

  private async call<T>(
    method: HttpMethod,
    path: string,
    body?: unknown,
    query?: Record<string, string | number | undefined>,
  ): Promise<T> {
    const token = await this.auth.getAccessToken();
    if (!token) throw new ApiError(401, 'Signed out');
    try {
      return await this.http.request<T>(method, path, { body, query, token });
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401) throw err;
      const fresh = await this.auth.getAccessToken({ forceRefresh: true });
      if (!fresh) throw err;
      return this.http.request<T>(method, path, { body, query, token: fresh });
    }
  }
}
