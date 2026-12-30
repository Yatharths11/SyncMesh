import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useServices } from '../../app/ServicesContext';
import { AppText } from '../../components/AppText';
import { Avatar } from '../../components/Avatar';
import { Button } from '../../components/Button';
import { EmptyState, ScreenScroll } from '../../components/Layout';
import { describeError, useResource } from '../../components/useResource';
import type { ScreenProps } from '../../navigation/types';
import { fetchDocuments } from '../../store/documentsSlice';
import { useAppDispatch } from '../../store/hooks';
import { useTheme } from '../../theme/ThemeProvider';

/** Opened from a share link: shows who invited you to what, then joins. */
export function InviteScreen({ route, navigation }: ScreenProps<'Invite'>) {
  const { token } = route.params;
  const { api } = useServices();
  const { colors } = useTheme();
  const dispatch = useAppDispatch();
  const preview = useResource(() => api.previewInvite(token), [api, token]);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setJoining(true);
    setError(null);
    try {
      const { documentId } = await api.acceptInvite(token);
      void dispatch(fetchDocuments({ list: 'updated' }));
      navigation.replace('Editor', { documentId });
    } catch (err) {
      setError(describeError(err));
      setJoining(false);
    }
  }

  if (preview.loading && !preview.data) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.textFaint} />
      </View>
    );
  }
  if (!preview.data) {
    return (
      <ScreenScroll>
        <EmptyState title="This invite can't be opened" message={preview.error ?? 'It may have expired or been revoked.'}>
          <Button title="Try again" kind="secondary" onPress={preview.reload} />
        </EmptyState>
      </ScreenScroll>
    );
  }

  const p = preview.data;
  const alreadyIn = p.existingRole !== null;
  return (
    <ScreenScroll contentContainerStyle={styles.page}>
      <Avatar person={p.invitedBy} size={56} />
      <AppText variant="callout" tone="muted" style={styles.lead}>
        {p.invitedBy.displayName} invited you to {p.role === 'editor' ? 'edit' : 'read'}
      </AppText>
      <AppText variant="display" style={styles.title}>
        {p.title || 'Untitled'}
      </AppText>
      {error ? (
        <AppText variant="footnote" tone="danger" style={styles.error}>
          {error}
        </AppText>
      ) : null}
      {alreadyIn ? (
        <Button title="Open document" onPress={() => navigation.replace('Editor', { documentId: p.documentId })} />
      ) : (
        <Button title={p.role === 'editor' ? 'Join and start editing' : 'Join as a reader'} onPress={accept} loading={joining} />
      )}
      {alreadyIn ? (
        <AppText variant="footnote" tone="faint" style={styles.note}>
          You already have access to this document.
        </AppText>
      ) : null}
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  page: { paddingTop: 48, paddingHorizontal: 28 },
  lead: { marginTop: 20 },
  title: { marginTop: 6, marginBottom: 32 },
  error: { marginBottom: 12 },
  note: { marginTop: 12, textAlign: 'center' },
});
