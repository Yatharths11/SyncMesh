import type { DocumentRole } from '../../documents/document-role.js';
import type { PublicUser } from '../../users/dto/user.response.js';
import type { InviteRole, ShareLink } from '../entities/share-link.entity.js';

export interface ShareLinkResponse {
  id: string;
  role: InviteRole;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  maxUses: number | null;
  useCount: number;
}

/** Only returned at creation: the raw token can never be shown again. */
export interface CreatedShareLinkResponse extends ShareLinkResponse {
  token: string;
  url: string;
}

export interface MemberResponse extends PublicUser {
  email: string;
  role: DocumentRole;
  joinedAt: string;
}

export interface InvitePreviewResponse {
  documentId: string;
  title: string;
  role: InviteRole;
  invitedBy: PublicUser;
  /** Set when the caller already has access (the app can skip straight to the doc). */
  existingRole: DocumentRole | null;
}

export function toShareLinkResponse(l: ShareLink): ShareLinkResponse {
  return {
    id: l.id,
    role: l.role,
    createdBy: l.createdBy,
    createdAt: l.createdAt.toISOString(),
    expiresAt: l.expiresAt?.toISOString() ?? null,
    maxUses: l.maxUses,
    useCount: l.useCount,
  };
}
