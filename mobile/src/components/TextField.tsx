import React, { forwardRef, useState } from 'react';
import { StyleSheet, TextInput, type TextInputInstance, type TextInputProps, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { AppText } from './AppText';

interface TextFieldProps extends TextInputProps {
  label: string;
  hint?: string;
  error?: string | null;
}

export const TextField = forwardRef<TextInputInstance, TextFieldProps>(function TextFieldImpl(
  { label, hint, error, style, onFocus, onBlur, ...rest },
  ref,
) {
  const { colors, radii, typography } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.wrapper}>
      <AppText variant="label" tone="muted" style={styles.label}>
        {label}
      </AppText>
      <TextInput
        ref={ref}
        placeholderTextColor={colors.textFaint}
        selectionColor={colors.accent}
        accessibilityLabel={label}
        {...rest}
        onFocus={e => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={e => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[
          styles.input,
          typography.body,
          {
            color: colors.text,
            backgroundColor: colors.surface,
            borderColor: error ? colors.danger : focused ? colors.accent : colors.border,
            borderRadius: radii.md,
          },
          style,
        ]}
      />
      {error ? (
        <AppText variant="footnote" tone="danger" style={styles.hint}>
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="footnote" tone="faint" style={styles.hint}>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: { marginBottom: 18 },
  label: { marginBottom: 6 },
  input: { minHeight: 50, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1 },
  hint: { marginTop: 6 },
});
