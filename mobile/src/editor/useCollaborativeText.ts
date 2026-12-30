import { useCallback, useEffect, useRef, useState } from 'react';
import type { TextInputSelectionChangeEvent } from 'react-native';
import type * as Y from 'yjs';
import { applyTextDiff } from '../sync/documentSchema';
import { caretAfterEdit, type TextDelta, transformIndex } from './textMapping';

export const ORIGIN_LOCAL_EDIT = Symbol('local-edit');

export interface Selection {
  start: number;
  end: number;
}

/**
 * Binds a TextInput to a Y.Text.
 *
 * Typing updates React state and the Y.Text in the same tick. Nothing waits
 * for disk or network, which is what keeps typing smooth offline. Remote
 * changes re-render the input and move the local caret along with the text
 * around it (see transformIndex), so a collaborator typing above you doesn't
 * shove your cursor around.
 */
export function useCollaborativeText(ytext: Y.Text | null, onSelection?: (s: Selection) => void) {
  const [value, setValue] = useState(() => ytext?.toString() ?? '');
  const [forcedSelection, setForcedSelection] = useState<Selection | undefined>(undefined);
  const selection = useRef<Selection>({ start: 0, end: 0 });
  const valueRef = useRef(value);
  const onSelectionRef = useRef(onSelection);
  onSelectionRef.current = onSelection;

  useEffect(() => {
    if (!ytext) return;
    const initial = ytext.toString();
    valueRef.current = initial;
    setValue(initial);
    const observer = (event: Y.YTextEvent, tr: Y.Transaction) => {
      if (tr.origin === ORIGIN_LOCAL_EDIT) return; // already on screen
      const delta = event.delta as TextDelta;
      const before = selection.current;
      const next = { start: transformIndex(delta, before.start), end: transformIndex(delta, before.end) };
      const text = ytext.toString();
      valueRef.current = text;
      selection.current = next;
      setValue(text);
      if (next.start !== before.start || next.end !== before.end) setForcedSelection(next);
    };
    ytext.observe(observer);
    return () => ytext.unobserve(observer);
  }, [ytext]);

  const onChangeText = useCallback(
    (next: string) => {
      if (!ytext) return;
      const prev = valueRef.current;
      const caret = caretAfterEdit(selection.current.end, prev.length, next.length);
      valueRef.current = next;
      setValue(next);
      ytext.doc!.transact(() => applyTextDiff(ytext, next, caret), ORIGIN_LOCAL_EDIT);
    },
    [ytext],
  );

  const onSelectionChange = useCallback((e: TextInputSelectionChangeEvent) => {
    selection.current = e.nativeEvent.selection;
    // The native input has taken over again; stop forcing a position.
    setForcedSelection(undefined);
    onSelectionRef.current?.(e.nativeEvent.selection);
  }, []);

  return { value, onChangeText, onSelectionChange, selection: forcedSelection, selectionRef: selection };
}
