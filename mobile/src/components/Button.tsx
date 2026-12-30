import React from 'react';
import { ActivityIndicator, Pressable, type PressableProps, StyleSheet, type ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { AppText } from './AppText';

type Kind = 'primary' | 'secondary' | 'plain' | 'destructive';

interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  title: string;
  kind?: Kind;
  loading?: boolean;
  style?: ViewStyle;
  compact?: boolean;
}

export function Button({ title, kind = 'primary', loading, disabled, style, compact, ...rest }: ButtonProps) {
  const { colors, radii } = useTheme();
  const inactive = disabled || loading;
  const palette = {
    primary: { bg: colors.accent, pressed: colors.accentPressed, fg: colors.onAccent, border: 'transparent' },
    secondary: { bg: colors.surface, pressed: colors.surfaceMuted, fg: colors.text, border: colors.border },
    plain: { bg: 'transparent', pressed: colors.surfaceMuted, fg: colors.accent, border: 'transparent' },
    destructive: { bg: colors.dangerSoft, pressed: colors.dangerSoft, fg: colors.danger, border: 'transparent' },
  }[kind];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      {...rest}
      style={({ pressed }) => [
        styles.base,
        compact && styles.compact,
        {
          backgroundColor: pressed ? palette.pressed : palette.bg,
          borderColor: palette.border,
          borderRadius: radii.md,
          opacity: inactive && !loading ? 0.5 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.fg} />
      ) : (
        <AppText variant="headline" style={{ color: palette.fg, fontSize: compact ? 15 : 16 }}>
          {title}
        </AppText>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 50,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  compact: { minHeight: 36, paddingHorizontal: 12 },
});
