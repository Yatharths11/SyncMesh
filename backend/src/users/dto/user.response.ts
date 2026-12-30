import type { User } from '../entities/user.entity.js';

/** Public shape of a user. Keeps the entity (and its hash column) off the wire. */
export interface UserResponse {
  id: string;
  email: string;
  displayName: string;
  avatarColor: string;
  createdAt: string;
}

export function toUserResponse(user: User): UserResponse {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarColor: user.avatarColor,
    createdAt: user.createdAt.toISOString(),
  };
}

/** What collaborators see about each other: no email unless you share a doc. */
export interface PublicUser {
  id: string;
  displayName: string;
  avatarColor: string;
}

export function toPublicUser(user: Pick<User, 'id' | 'displayName' | 'avatarColor'>): PublicUser {
  return { id: user.id, displayName: user.displayName, avatarColor: user.avatarColor };
}
