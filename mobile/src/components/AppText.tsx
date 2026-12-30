import React from 'react';
import { Text, type TextProps } from 'react-native';
import type { TypographyVariant } from '../theme/tokens';
import { useTheme } from '../theme/ThemeProvider';

type Tone = 'default' | 'muted' | 'faint' | 'accent' | 'danger' | 'onAccent';

export interface AppTextProps extends TextProps {
  variant?: TypographyVariant;
  tone?: Tone;
}

export function AppText({ variant = 'body', tone = 'default', style, ...rest }: AppTextProps) {
  const { colors, typography } = useTheme();
  const color = {
    default: colors.text,
    muted: colors.textMuted,
    faint: colors.textFaint,
    accent: colors.accent,
    danger: colors.danger,
    onAccent: colors.onAccent,
  }[tone];
  return <Text {...rest} style={[typography[variant], { color }, style]} />;
}
