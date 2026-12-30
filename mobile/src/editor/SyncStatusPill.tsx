import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import type { DocumentSyncState } from '../sync/DocumentSync';
import { deriveIndicator, MERGED_VISIBLE_MS } from '../sync/syncIndicator';
import { useTheme } from '../theme/ThemeProvider';
import { formatRelativeTime } from '../utils/time';

/** Re-render on a timer so "Conflict resolved" expires and relative times stay fresh. */
function useNow(state: DocumentSyncState | undefined): number {
  const [now, setNow] = useState(Date.now());
  const mergedAt = state?.lastMergedAt ?? null;
  useEffect(() => {
    if (mergedAt && Date.now() - mergedAt < MERGED_VISIBLE_MS) {
      const t = setTimeout(() => setNow(Date.now()), MERGED_VISIBLE_MS - (Date.now() - mergedAt) + 50);
      return () => clearTimeout(t);
    }
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [mergedAt]);
  return now;
}

/**
 * The editor's sync indicator: a small dot and word in the header. It fades
 * between states rather than flashing, and tapping it explains exactly where
 * the user's edits are.
 */
export function SyncStatusPill({ state }: { state: DocumentSyncState | undefined }) {
  const { colors, radii } = useTheme();
  const now = useNow(state);
  const indicator = deriveIndicator(state, now);
  const [open, setOpen] = useState(false);
  const tint = colors.status[indicator.tone];

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Sync status: ${indicator.label}`}
        accessibilityHint="Shows where your edits are saved"
        accessibilityLiveRegion="polite"
      >
        <Animated.View
          key={indicator.label}
          entering={FadeIn.duration(220)}
          exiting={FadeOut.duration(160)}
          style={[styles.pill, { borderRadius: radii.pill, backgroundColor: colors.surfaceMuted }]}
        >
          {indicator.tone === 'syncing' ? (
            <View style={[styles.ring, { borderColor: tint }]} />
          ) : (
            <View style={[styles.dot, { backgroundColor: tint }]} />
          )}
          <AppText variant="caption" style={{ color: colors.textMuted }} numberOfLines={1}>
            {indicator.label}
          </AppText>
        </Animated.View>
      </Pressable>
      <SyncDetailSheet visible={open} onClose={() => setOpen(false)} state={state} now={now} />
    </>
  );
}

function SyncDetailSheet({
  visible,
  onClose,
  state,
  now,
}: {
  visible: boolean;
  onClose: () => void;
  state: DocumentSyncState | undefined;
  now: number;
}) {
  const { colors, radii } = useTheme();
  const insets = useSafeAreaInsets();
  const indicator = deriveIndicator(state, now);
  const facts: Array<[string, string]> = state
    ? [
        ['Connection', { online: 'Online', connecting: 'Connecting', offline: 'Offline' }[state.connection]],
        ['On this device', state.savedLocally ? 'Saved' : 'Saving…'],
        ['Waiting for the server', state.pendingEdits === 0 ? 'Nothing' : `${state.pendingEdits} ${state.pendingEdits === 1 ? 'edit' : 'edits'}`],
        ['Last fully synced', state.lastSyncedAt ? formatRelativeTime(state.lastSyncedAt, now) : 'Not yet'],
      ]
    : [];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose} accessibilityLabel="Close" />
      <View
        style={[
          styles.sheet,
          { backgroundColor: colors.surface, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg, paddingBottom: insets.bottom + 16 },
        ]}
      >
        <View style={styles.sheetTitle}>
          <View style={[styles.dotLarge, { backgroundColor: colors.status[indicator.tone] }]} />
          <AppText variant="title">{indicator.label}</AppText>
        </View>
        <AppText variant="callout" tone="muted" style={styles.detail}>
          {indicator.detail}
        </AppText>
        {facts.map(([k, v]) => (
          <View key={k} style={[styles.fact, { borderTopColor: colors.border }]}>
            <AppText variant="callout" tone="muted">
              {k}
            </AppText>
            <AppText variant="callout">{v}</AppText>
          </View>
        ))}
        <AppText variant="footnote" tone="faint" style={styles.explainer}>
          Edits are saved on this device first, then sent to the server. “Synced” means the server has stored
          every one of them. If you and someone else edit while apart, both sets of changes are merged
          automatically when you reconnect.
        </AppText>
        <Button title="Done" kind="secondary" onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, maxWidth: 190 },
  dot: { width: 7, height: 7, borderRadius: 4, marginRight: 6 },
  ring: { width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, marginRight: 6 },
  backdrop: { ...StyleSheet.absoluteFill },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingTop: 24 },
  sheetTitle: { flexDirection: 'row', alignItems: 'center' },
  dotLarge: { width: 10, height: 10, borderRadius: 5, marginRight: 10 },
  detail: { marginTop: 8, marginBottom: 16 },
  fact: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 11, borderTopWidth: StyleSheet.hairlineWidth },
  explainer: { marginTop: 16, marginBottom: 20 },
});
