import type { PublicUser } from '../../users/dto/user.response.js';
import type { DocumentRole } from '../document-role.js';

export interface DocumentSummary {
  id: string;
  title: string;
  preview: string;
  role: DocumentRole;
  owner: PublicUser;
  /** First few members for the avatar stack; `memberCount` has the total. */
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
