import type { DocumentSnapshot } from '../entities/document-snapshot.entity.js';

export interface VersionSummary {
  id: string;
  kind: DocumentSnapshot['kind'];
  label: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface VersionDetail extends VersionSummary {
  title: string;
  body: string;
}

export function toVersionSummary(s: DocumentSnapshot): VersionSummary {
  return {
    id: String(s.id),
    kind: s.kind,
    label: s.label,
    createdBy: s.createdBy,
    createdAt: new Date(s.createdAt).toISOString(),
  };
}
