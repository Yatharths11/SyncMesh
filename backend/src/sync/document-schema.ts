import * as Y from 'yjs';

/**
 * Shape of a SyncMesh Y.Doc. Must match mobile/src/sync/documentSchema.ts.
 *
 *   title: Y.Text  - the document title (CRDT, so offline renames merge too)
 *   body:  Y.Text  - the document body
 */
export const TITLE_KEY = 'title';
export const BODY_KEY = 'body';

export function readDocument(doc: Y.Doc): { title: string; body: string } {
  return { title: doc.getText(TITLE_KEY).toString(), body: doc.getText(BODY_KEY).toString() };
}

/** Values denormalised into the `documents` row for the list screen and search. */
export function deriveMetadata(doc: Y.Doc): { title: string; preview: string } {
  const { title, body } = readDocument(doc);
  return {
    title: title.replace(/\s+/g, ' ').trim(),
    preview: body.replace(/\s+/g, ' ').trim().slice(0, 280),
  };
}

/**
 * Turns `ytext` into `next` with the smallest single splice (common prefix /
 * suffix diff). Replacing the whole string instead would delete and re-insert
 * every character, which would clobber concurrent edits from other users.
 */
export function applyTextDiff(ytext: Y.Text, next: string): void {
  const prev = ytext.toString();
  if (prev === next) return;
  let start = 0;
  const maxStart = Math.min(prev.length, next.length);
  while (start < maxStart && prev.charCodeAt(start) === next.charCodeAt(start)) start++;
  let endPrev = prev.length;
  let endNext = next.length;
  while (endPrev > start && endNext > start && prev.charCodeAt(endPrev - 1) === next.charCodeAt(endNext - 1)) {
    endPrev--;
    endNext--;
  }
  // Never split a surrogate pair (emoji etc.): widen the splice to whole code points.
  if (start > 0 && isHighSurrogate(prev.charCodeAt(start - 1))) start--;
  if (endPrev < prev.length && isLowSurrogate(prev.charCodeAt(endPrev))) {
    endPrev++;
    endNext++;
  }
  if (endPrev > start) ytext.delete(start, endPrev - start);
  if (endNext > start) ytext.insert(start, next.slice(start, endNext));
}

const isHighSurrogate = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLowSurrogate = (c: number) => c >= 0xdc00 && c <= 0xdfff;
