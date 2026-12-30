import React from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { useServices } from '../../app/ServicesContext';
import type { SessionInfo } from '../../api/types';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Banner, Row, ScreenScroll, Section } from '../../components/Layout';
import { describeError, useResource } from '../../components/useResource';
import { useTheme } from '../../theme/ThemeProvider';
import { formatRelativeTime } from '../../utils/time';

const PLATFORM_GLYPH: Record<string, string> = { ios: '', android: '◆', web: '◎', other: '○' };

/**
 * Where this account is signed in. Signing a device out takes effect at once:
 * its refresh token stops working and its live sockets are dropped on every
 * server instance (Redis pub/sub), not just the one handling this request.
 */
export function SessionsScreen() {
  const { api } = useServices();
  const { colors } = useTheme();
  const sessions = useResource(() => api.listSessions(), [api]);
  const current = sessions.data?.find(s => s.current);
  const others = sessions.data?.filter(s => !s.current) ?? [];

  function revoke(s: SessionInfo) {
    Alert.alert(`Sign out ${s.deviceName}?`, 'Unsynced edits on that device will be lost.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.revokeSession(s.id);
            sessions.setData(prev => prev?.filter(x => x.id !== s.id) ?? null);
          } catch (err) {
            Alert.alert('Not signed out', describeError(err));
          }
        },
      },
    ]);
  }

  function revokeAll() {
    Alert.alert('Sign out all other devices?', 'Unsynced edits on those devices will be lost.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out all',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.revokeOtherSessions();
            sessions.setData(prev => prev?.filter(x => x.current) ?? null);
          } catch (err) {
            Alert.alert('Not signed out', describeError(err));
          }
        },
      },
    ]);
  }

  const describe = (s: SessionInfo) =>
    [s.current ? 'Active now' : `Last active ${formatRelativeTime(s.lastUsedAt)}`, s.ipAddress].filter(Boolean).join(' · ');

  return (
    <ScreenScroll>
      {sessions.error ? (
        <Banner tone="danger" message={sessions.error} action={{ label: 'Retry', onPress: sessions.reload }} style={styles.banner} />
      ) : null}
      {sessions.loading && !sessions.data ? <ActivityIndicator color={colors.textFaint} style={styles.loading} /> : null}

      {current ? (
        <Section title="This device">
          <Row left={<Glyph platform={current.platform} />} title={current.deviceName} subtitle={describe(current)} />
        </Section>
      ) : null}

      {sessions.data ? (
        <Section
          title="Other devices"
          footer={others.length ? 'Signing out a device ends its session immediately, even if it is online right now.' : undefined}
        >
          {others.length === 0 ? (
            <View style={styles.none}>
              <AppText variant="callout" tone="muted">
                You're not signed in anywhere else.
              </AppText>
            </View>
          ) : (
            others.map(s => (
              <Row
                key={s.id}
                left={<Glyph platform={s.platform} />}
                title={s.deviceName}
                subtitle={describe(s)}
                value="Sign out"
                onPress={() => revoke(s)}
              />
            ))
          )}
        </Section>
      ) : null}

      {others.length > 1 ? <Button title="Sign out all other devices" kind="destructive" onPress={revokeAll} /> : null}
    </ScreenScroll>
  );
}

function Glyph({ platform }: { platform: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.glyph, { backgroundColor: colors.surfaceMuted }]}>
      <AppText variant="callout" tone="muted">
        {PLATFORM_GLYPH[platform] ?? '○'}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { marginBottom: 16 },
  loading: { marginTop: 40 },
  none: { padding: 16 },
  glyph: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
