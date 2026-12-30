export const DOCUMENT_ROLES = ['viewer', 'editor', 'owner'] as const;
export type DocumentRole = (typeof DOCUMENT_ROLES)[number];

const RANK: Record<DocumentRole, number> = { viewer: 1, editor: 2, owner: 3 };

/** True if `role` grants at least the privileges of `required`. */
export function roleAtLeast(role: DocumentRole | null | undefined, required: DocumentRole): boolean {
  return role != null && RANK[role] >= RANK[required];
}

export function higherRole(a: DocumentRole, b: DocumentRole): DocumentRole {
  return RANK[a] >= RANK[b] ? a : b;
}

/** What each role may do. Centralised so the HTTP API and the socket layer agree. */
export const can = {
  read: (r: DocumentRole | null) => roleAtLeast(r, 'viewer'),
  edit: (r: DocumentRole | null) => roleAtLeast(r, 'editor'),
  /** Editors may invite, but only at their own level or below (see SharingService). */
  invite: (r: DocumentRole | null) => roleAtLeast(r, 'editor'),
  manageMembers: (r: DocumentRole | null) => roleAtLeast(r, 'owner'),
  delete: (r: DocumentRole | null) => roleAtLeast(r, 'owner'),
};
