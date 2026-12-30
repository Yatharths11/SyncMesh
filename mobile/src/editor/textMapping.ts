/** A Y.Text change, as reported by `ytext.observe` (event.delta). */
export type TextDelta = Array<{ insert?: string | object; retain?: number; delete?: number }>;

/**
 * Where an index in the old text ends up after a remote change. Used to keep
 * the local caret where the user left it when someone else edits above it.
 *
 * A remote insertion exactly at the caret leaves the caret before it, so
 * text arriving from someone else never jumps the cursor forward.
 */
export function transformIndex(delta: TextDelta, index: number): number {
  let pos = 0; // position in the old text
  let result = index;
  for (const op of delta) {
    if (pos > index) break;
    if (op.retain !== undefined) {
      pos += op.retain;
    } else if (op.insert !== undefined) {
      const len = typeof op.insert === 'string' ? op.insert.length : 1;
      if (pos < index) result += len;
    } else if (op.delete !== undefined) {
      if (pos < index) result -= Math.min(op.delete, index - pos);
      pos += op.delete;
    }
  }
  return Math.max(0, result);
}

/** Caret position after an edit, from the selection the user had before it. */
export function caretAfterEdit(prevSelectionEnd: number, prevLength: number, nextLength: number): number {
  return Math.max(0, Math.min(nextLength, prevSelectionEnd + (nextLength - prevLength)));
}

export interface Mark {
  /** Inclusive start, exclusive end (UTF-16 indices). */
  start: number;
  end: number;
  color: string;
}

export interface Segment {
  text: string;
  color: string | null;
}

/**
 * Splits `text` into runs for the presence overlay: each run is either plain
 * or tinted with a collaborator's colour. Later marks win where they overlap.
 */
export function buildSegments(text: string, marks: Mark[]): Segment[] {
  if (marks.length === 0) return [{ text, color: null }];
  const colors: Array<string | null> = new Array(text.length).fill(null);
  for (const m of marks) {
    const start = Math.max(0, Math.min(m.start, text.length));
    const end = Math.max(start, Math.min(m.end, text.length));
    for (let i = start; i < end; i++) colors[i] = m.color;
  }
  const segments: Segment[] = [];
  let runStart = 0;
  for (let i = 1; i <= text.length; i++) {
    if (i === text.length || colors[i] !== colors[runStart]) {
      segments.push({ text: text.slice(runStart, i), color: colors[runStart] });
      runStart = i;
    }
  }
  return segments.length ? segments : [{ text, color: null }];
}

/**
 * A collapsed remote caret has no width, and a Text overlay can't draw a
 * bar between two characters, so we tint the character the caret sits
 * after (or before, at the start of a line). Never a newline, never half of
 * a surrogate pair.
 */
export function caretMark(text: string, index: number, color: string): Mark | null {
  const at = (i: number) => text.charCodeAt(i);
  const isNewline = (i: number) => text[i] === '\n';
  let start: number;
  if (index > 0 && !isNewline(index - 1)) start = index - 1;
  else if (index < text.length && !isNewline(index)) start = index;
  else return null;
  let end = start + 1;
  if (start > 0 && at(start) >= 0xdc00 && at(start) <= 0xdfff) start--;
  if (end < text.length && at(end) >= 0xdc00 && at(end) <= 0xdfff) end++;
  return { start, end, color };
}
