import * as Y from 'yjs';
import { buildSegments, caretAfterEdit, caretMark, transformIndex } from '../../src/editor/textMapping';

describe('transformIndex', () => {
  it('shifts the caret by text inserted or deleted before it', () => {
    expect(transformIndex([{ insert: 'abc' }], 5)).toBe(8);
    expect(transformIndex([{ retain: 2 }, { delete: 2 }], 5)).toBe(3);
    expect(transformIndex([{ retain: 10 }, { insert: 'x' }], 5)).toBe(5);
  });

  it('clamps when the deletion covers the caret', () => {
    expect(transformIndex([{ retain: 2 }, { delete: 10 }], 5)).toBe(2);
  });

  it('keeps the caret before text inserted exactly at it', () => {
    expect(transformIndex([{ retain: 5 }, { insert: 'remote' }], 5)).toBe(5);
  });

  it('agrees with real Yjs deltas', () => {
    const doc = new Y.Doc();
    const text = doc.getText('body');
    text.insert(0, 'hello world');
    let delta: any = null;
    text.observe(e => (delta = e.delta));
    doc.transact(() => {
      text.insert(0, '>> ');
      text.delete(9, 6); // " world" (shifted by the insert)
    });
    // A caret after "hello" (index 5) is now after ">> hello" (index 8).
    expect(transformIndex(delta, 5)).toBe(8);
  });
});

describe('caretAfterEdit', () => {
  it('derives the caret from the previous selection and the length change', () => {
    expect(caretAfterEdit(3, 10, 11)).toBe(4); // typed one char at 3
    expect(caretAfterEdit(3, 10, 9)).toBe(2); // backspace at 3
    expect(caretAfterEdit(8, 10, 6)).toBe(4); // replaced a selection ending at 8
  });
});

describe('presence overlay segments', () => {
  it('splits text into tinted and plain runs', () => {
    expect(buildSegments('hello world', [{ start: 6, end: 11, color: 'blue' }])).toEqual([
      { text: 'hello ', color: null },
      { text: 'world', color: 'blue' },
    ]);
  });

  it('tints the character before a caret, never a newline', () => {
    expect(caretMark('ab\ncd', 2, 'red')).toEqual({ start: 1, end: 2, color: 'red' });
    expect(caretMark('ab\ncd', 3, 'red')).toEqual({ start: 3, end: 4, color: 'red' });
    expect(caretMark('\n', 1, 'red')).toBeNull();
  });

  it('keeps emoji whole', () => {
    expect(caretMark('a😀', 3, 'red')).toEqual({ start: 1, end: 3, color: 'red' });
  });
});
