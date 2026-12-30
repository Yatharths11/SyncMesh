import * as Y from 'yjs';

/**
 * Shape of a SyncMesh Y.Doc. Must match backend/src/sync/document-schema.ts.
 *
 *   title: Y.Text  - the document title (a CRDT, so offline renames merge too)
 *   body:  Y.Text  - the document body
 */
export const TITLE_KEY = 'title';
export const BODY_KEY = 'body';

export function readDocument(doc: Y.Doc): { title: string; body: string } {
  return { title: doc.getText(TITLE_KEY).toString(), body: doc.getText(BODY_KEY).toString() };
}

/** Same derivation the server uses for the list row, so offline rows look right. */
export function derivePreview(body: string): string {
  return body.replace(/\s+/g, ' ').trim().slice(0, 280);
}

export interface TextSplice {
  index: number;
  deleteCount: number;
  insert: string;
}

/**
 * The smallest single splice that turns `prev` into `next` (common prefix and
 * suffix). A TextInput reports whole strings, and replacing the whole Y.Text
 * would delete and re-insert every character, clobbering concurrent edits
 * from other people. A splice touches only what the user actually changed.
 *
 * `caret` (the selection end after the edit) settles ambiguity in runs of
 * repeated characters: typing "a" into "aa" could be an insert at 0, 1 or 2,
 * and only the caret knows. Picking the right one matters when someone else
 * is editing the same spot.
 */
export function computeSplice(prev: string, next: string, caret?: number): TextSplice | null {
  if (prev === next) return null;
  let start = 0;
  const maxStart = Math.min(prev.length, next.length);
  while (start < maxStart && prev.charCodeAt(start) === next.charCodeAt(start)) start++;
  let endPrev = prev.length;
  let endNext = next.length;
  while (
    endPrev > start &&
    endNext > start &&
    prev.charCodeAt(endPrev - 1) === next.charCodeAt(endNext - 1)
  ) {
    endPrev--;
    endNext--;
  }

  // The prefix scan pushes an ambiguous edit as far right as it can. If the
  // caret says the change ended earlier, slide the splice left: inside an
  // ambiguous run the shifted window describes the same transformation.
  if (caret !== undefined && caret >= 0 && caret < endNext) {
    const shift = Math.min(endNext - caret, start);
    let ok = shift > 0;
    for (let i = 1; ok && i <= shift; i++) {
      // Sliding by one is valid only if the characters leaving and entering match.
      if (next.charCodeAt(start - i) !== next.charCodeAt(endNext - i)) ok = false;
      if (prev.charCodeAt(start - i) !== prev.charCodeAt(endPrev - i)) ok = false;
    }
    if (ok) {
      start -= shift;
      endPrev -= shift;
      endNext -= shift;
    }
  }

  // Never split a surrogate pair (emoji etc.): widen the splice to whole code points.
  if (start > 0 && isHighSurrogate(prev.charCodeAt(start - 1))) start--;
  if (endPrev < prev.length && isLowSurrogate(prev.charCodeAt(endPrev))) {
    endPrev++;
    endNext++;
  }
  return { index: start, deleteCount: endPrev - start, insert: next.slice(start, endNext) };
}

/** Applies the minimal splice to `ytext` so it reads `next`. */
export function applyTextDiff(ytext: Y.Text, next: string, caret?: number): void {
  const splice = computeSplice(ytext.toString(), next, caret);
  if (!splice) return;
  if (splice.deleteCount > 0) ytext.delete(splice.index, splice.deleteCount);
  if (splice.insert.length > 0) ytext.insert(splice.index, splice.insert);
}

const isHighSurrogate = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLowSurrogate = (c: number) => c >= 0xdc00 && c <= 0xdfff;
