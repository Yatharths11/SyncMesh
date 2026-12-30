import * as Y from 'yjs';
import { applyTextDiff, deriveMetadata } from './document-schema.js';

describe('applyTextDiff', () => {
  it.each([
    ['', 'hello'],
    ['hello', ''],
    ['hello world', 'hello brave world'],
    ['abcdef', 'abXYef'],
    ['aaaa', 'aaaaa'],
    ['emoji 🙂 here', 'emoji 🙃 here'],
  ])('turns %j into %j', (from, to) => {
    const doc = new Y.Doc();
    const text = doc.getText('t');
    text.insert(0, from);
    applyTextDiff(text, to);
    expect(text.toString()).toBe(to);
  });

  it('touches only the changed span, so a concurrent edit elsewhere survives', () => {
    const a = new Y.Doc();
    a.getText('t').insert(0, 'The quick fox');
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));

    applyTextDiff(a.getText('t'), 'The quick brown fox'); // a: whole-text "replace" from an input box
    b.getText('t').insert(13, ' jumps'); // b: concurrent append

    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(a.getText('t').toString()).toBe('The quick brown fox jumps');
    expect(b.getText('t').toString()).toBe(a.getText('t').toString());
  });
});

describe('deriveMetadata', () => {
  it('normalises whitespace and truncates the preview', () => {
    const doc = new Y.Doc();
    doc.getText('title').insert(0, '  Weekly\nnotes ');
    doc.getText('body').insert(0, 'a\n\n b'.padEnd(400, 'x'));
    const meta = deriveMetadata(doc);
    expect(meta.title).toBe('Weekly notes');
    expect(meta.preview.startsWith('a b')).toBe(true);
    expect(meta.preview).toHaveLength(280);
  });
});
