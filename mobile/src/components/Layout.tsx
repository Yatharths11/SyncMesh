import React from 'react';
import {
  Pressable,
  type PressableProps,
  ScrollView,
  type ScrollViewProps,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { AppText } from './AppText';

/** Full-height scrolling page with the theme background. */
export function ScreenScroll({ children, contentContainerStyle, ...rest }: ScrollViewProps) {
  const { colors } = useTheme();
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.page, contentContainerStyle]}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      {...rest}
    >
      {children}
    </ScrollView>
  );
}

/** A titled group of rows, settings-style. */
export function Section({ title, footer, children }: { title?: string; footer?: string; children: React.ReactNode }) {
  const { colors, radii } = useTheme();
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.section}>
      {title ? (
        <AppText variant="label" tone="faint" style={styles.sectionTitle}>
          {title}
        </AppText>
      ) : null}
      <View style={{ backgroundColor: colors.surface, borderRadius: radii.lg, overflow: 'hidden' }}>
        {rows.map((row, i) => (
          <View
            key={i}
            style={i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border } : null}
          >
            {row}
          </View>
        ))}
      </View>
      {footer ? (
        <AppText variant="footnote" tone="faint" style={styles.sectionFooter}>
          {footer}
        </AppText>
      ) : null}
    </View>
  );
}

interface RowProps extends Omit<PressableProps, 'style' | 'children'> {
  title: string;
  subtitle?: string;
  value?: string;
  left?: React.ReactNode;
  right?: React.ReactNode;
  destructive?: boolean;
}

export function Row({ title, subtitle, value, left, right, destructive, onPress, ...rest }: RowProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      {...rest}
      style={({ pressed }) => [styles.row, pressed && onPress ? { backgroundColor: colors.surfaceMuted } : null]}
    >
      {left ? <View style={styles.rowLeft}>{left}</View> : null}
      <View style={styles.rowBody}>
        <AppText variant="callout" tone={destructive ? 'danger' : 'default'} numberOfLines={1}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="footnote" tone="muted" numberOfLines={2} style={styles.rowSubtitle}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {value ? (
        <AppText variant="callout" tone="muted" style={styles.rowValue}>
          {value}
        </AppText>
      ) : null}
      {right}
    </Pressable>
  );
}

export function Banner({
  tone = 'neutral',
  message,
  action,
  style,
}: {
  tone?: 'neutral' | 'danger' | 'accent';
  message: string;
  action?: { label: string; onPress: () => void };
  style?: ViewStyle;
}) {
  const { colors, radii } = useTheme();
  const bg = { neutral: colors.surfaceMuted, danger: colors.dangerSoft, accent: colors.accentSoft }[tone];
  return (
    <Animated.View
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(150)}
      style={[styles.banner, { backgroundColor: bg, borderRadius: radii.md }, style]}
    >
      <AppText variant="footnote" tone={tone === 'danger' ? 'danger' : 'muted'} style={styles.bannerText}>
        {message}
      </AppText>
      {action ? (
        <Pressable onPress={action.onPress} hitSlop={8} accessibilityRole="button">
          <AppText variant="footnote" tone="accent" style={styles.bannerAction}>
            {action.label}
          </AppText>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

export function EmptyState({ title, message, children }: { title: string; message: string; children?: React.ReactNode }) {
  return (
    <View style={styles.empty}>
      <AppText variant="title" style={styles.emptyTitle}>
        {title}
      </AppText>
      <AppText variant="callout" tone="muted" style={styles.emptyMessage}>
        {message}
      </AppText>
      {children}
    </View>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  const { colors, radii } = useTheme();
  return (
    <View style={[styles.segments, { backgroundColor: colors.surfaceMuted, borderRadius: radii.md }]} accessibilityRole="tablist">
      {options.map(o => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(o.value)}
            style={[
              styles.segment,
              { borderRadius: radii.md - 2 },
              active && { backgroundColor: colors.surface, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
            ]}
          >
            <AppText variant="footnote" tone={active ? 'default' : 'muted'} style={styles.segmentLabel}>
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 48 },
  section: { marginBottom: 28 },
  sectionTitle: { marginBottom: 8, marginLeft: 4 },
  sectionFooter: { marginTop: 8, marginHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 16, paddingVertical: 10 },
  rowLeft: { marginRight: 12 },
  rowBody: { flex: 1 },
  rowSubtitle: { marginTop: 2 },
  rowValue: { marginLeft: 12 },
  banner: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10 },
  bannerText: { flex: 1 },
  bannerAction: { fontWeight: '600', marginLeft: 12 },
  empty: { alignItems: 'center', paddingHorizontal: 32, paddingTop: 80 },
  emptyTitle: { textAlign: 'center', marginBottom: 8 },
  emptyMessage: { textAlign: 'center', marginBottom: 24 },
  segments: { flexDirection: 'row', padding: 2 },
  segment: { flex: 1, alignItems: 'center', paddingVertical: 7 },
  segmentLabel: { fontWeight: '600' },
});
