import { UUID_PATTERN } from '../utils/uuid';

export type DeepLink = { kind: 'invite'; token: string } | { kind: 'document'; documentId: string };

const INVITE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Understands:
 *   syncmesh://invite/<token>          share link (what the server hands out)
 *   syncmesh://doc/<uuid>              direct link to a document you can access
 *   https://<host>/invite/<token>      the same, if an https domain is configured
 *   https://<host>/doc/<uuid>
 *
 * Parsed by hand: React Native's URL class doesn't support custom schemes.
 */
export function parseDeepLink(url: string | null | undefined): DeepLink | null {
  if (!url) return null;
  const match = /^(?:syncmesh:\/\/|https?:\/\/[^/]+\/)([^?#]*)/i.exec(url.trim());
  if (!match) return null;
  const [kind, value, ...rest] = match[1].split('/').filter(Boolean);
  if (!value || rest.length > 0) return null;
  if (kind === 'invite' && INVITE_TOKEN.test(value)) return { kind: 'invite', token: value };
  if (kind === 'doc' && UUID_PATTERN.test(value)) {
    return { kind: 'document', documentId: value.toLowerCase() };
  }
  return null;
}
