import { fromBase64, toBase64 } from 'lib0/buffer';
import * as Y from 'yjs';

export { fromBase64, toBase64 };

/** Socket.io delivers binary attachments as ArrayBuffer (RN) or Buffer (Node). */
export function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  throw new TypeError('Expected binary data');
}

/** An update with no new structs and no deletions changes nothing. */
export function hasContent(update: Uint8Array): boolean {
  const decoded = Y.decodeUpdate(update);
  return decoded.structs.length > 0 || decoded.ds.clients.size > 0;
}

/** True if the update carries new content (insertions), ignoring the delete set. */
export function hasStructs(update: Uint8Array): boolean {
  return Y.decodeUpdate(update).structs.length > 0;
}
