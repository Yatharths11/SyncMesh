import React, { forwardRef, useMemo } from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  type TextInputSelectionChangeEvent,
  View,
} from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import type { RemoteCursor } from './presence';
import { buildSegments, caretMark, type Mark } from './textMapping';

interface Props {
  value: string;
  onChangeText: (text: string) => void;
  onSelectionChange: (e: TextInputSelectionChangeEvent) => void;
  selection?: { start: number; end: number };
  editable: boolean;
  cursors: RemoteCursor[];
  placeholder?: string;
}

/**
 * The document body with collaborators' cursors.
 *
 * A native TextInput can't draw other people's carets, and rewriting its
 * content as styled spans would disrupt typing (IME composition, autocorrect).
 * So the input stays plain, and a non-interactive Text with identical
 * metrics sits behind it. That Text renders the same string in transparent
 * ink, with collaborators' selections and carets as tinted backgrounds, so
 * the tints line up under the real characters.
 */
export const CollaborativeBody = forwardRef<TextInputInstance, Props>(function CollaborativeBodyImpl(
  { value, onChangeText, onSelectionChange, selection, editable, cursors, placeholder },
  ref,
) {
  const { colors, typography } = useTheme();

  const segments = useMemo(() => {
    if (cursors.length === 0) return null;
    const marks: Mark[] = [];
    for (const c of cursors) {
      if (c.anchor === c.head) {
        const m = caretMark(value, c.head, withAlpha(c.color, 0.55));
        if (m) marks.push(m);
      } else {
        marks.push({ start: Math.min(c.anchor, c.head), end: Math.max(c.anchor, c.head), color: withAlpha(c.color, 0.22) });
      }
    }
    return buildSegments(value, marks);
  }, [cursors, value]);

  const textStyle = [typography.body, styles.metrics];

  return (
    <View>
      {segments ? (
        <Text style={[textStyle, styles.overlay, { color: 'transparent' }]} pointerEvents="none" accessible={false}>
          {segments.map((s, i) =>
            s.color ? (
              <Text key={i} style={{ backgroundColor: s.color }}>
                {s.text}
              </Text>
            ) : (
              s.text
            ),
          )}
        </Text>
      ) : null}
      <TextInput
        ref={ref}
        value={value}
        onChangeText={onChangeText}
        onSelectionChange={onSelectionChange}
        selection={selection}
        editable={editable}
        multiline
        scrollEnabled={false}
        placeholder={placeholder}
        placeholderTextColor={colors.textFaint}
        selectionColor={colors.accent}
        textAlignVertical="top"
        accessibilityLabel="Document body"
        style={[textStyle, { color: colors.text, backgroundColor: 'transparent' }]}
      />
    </View>
  );
});

function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const a = Math.round(alpha * 255).toString(16).padStart(2, '0');
  return `#${m[1]}${a}`;
}

const styles = StyleSheet.create({
  // The input and the overlay must lay text out identically: no padding, no
  // extra font padding on Android, the same line height.
  metrics: {
    paddingTop: 0,
    paddingBottom: 0,
    paddingHorizontal: 0,
    margin: 0,
    minHeight: 320,
    ...Platform.select({ android: { includeFontPadding: false } }),
  },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0 },
});
