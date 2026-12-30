import * as Y from 'yjs';
import { applyTextDiff, computeSplice } from '../../src/sync/documentSchema';

describe('computeSplice', () => {
  it('finds the single changed region', () => {
    expect(computeSplice('hello world', 'hello brave world')).toEqual({ index: 6, deleteCount: 0, insert: 'brave ' });
    expect(computeSplice('hello world', 'hello')).toEqual({ index: 5, deleteCount: 6, insert: '' });
    expect(computeSplice('cat', 'cut')).toEqual({ index: 1, deleteCount: 1, insert: 'u' });
    expect(computeSplice('same', 'same')).toBeNull();
  });

  it('uses the caret to place an insert inside a run of identical characters', () => {
    // Typing "a" at the very start of "aa": without the caret we'd guess the end.
    expect(computeSplice('aa', 'aaa')).toEqual({ index: 2, deleteCount: 0, insert: 'a' });
    expect(computeSplice('aa', 'aaa', 1)).toEqual({ index: 0, deleteCount: 0, insert: 'a' });
    // Backspace on the first of three identical letters.
    expect(computeSplice('lll', 'll', 0)).toEqual({ index: 0, deleteCount: 1, insert: '' });
  });

  it('ignores a caret hint that is inconsistent with the edit', () => {
    expect(computeSplice('abc', 'abXc', 0)).toEqual({ index: 2, deleteCount: 0, insert: 'X' });
  });

  it('never splits a surrogate pair', () => {
    // 😀 and 😃 share their high surrogate.
    const s = computeSplice('a😀b', 'a😃b')!;
    expect(s.index).toBe(1);
    expect(s.deleteCount).toBe(2);
    expect(s.insert).toBe('😃');
  });
});

describe('applyTextDiff', () => {
  it('preserves a concurrent edit elsewhere in the text', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    a.getText('body').insert(0, 'The cat sat.');
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));

    applyTextDiff(a.getText('body'), 'The black cat sat.');
    applyTextDiff(b.getText('body'), 'The cat sat down.');
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));

    expect(a.getText('body').toString()).toBe('The black cat sat down.');
    expect(b.getText('body').toString()).toBe(a.getText('body').toString());
  });
});
