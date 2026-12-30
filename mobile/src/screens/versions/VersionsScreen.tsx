import React, { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { useServices } from '../../app/ServicesContext';
import type { VersionDetail, VersionSummary } from '../../api/types';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Banner, Row, ScreenScroll, Section } from '../../components/Layout';
import { describeError, useResource } from '../../components/useResource';
import type { ScreenProps } from '../../navigation/types';
import { selectDocumentById } from '../../store/documentsSlice';
import { useAppSelector } from '../../store/hooks';
import { useTheme } from '../../theme/ThemeProvider';
import { formatRelativeTime } from '../../utils/time';

const KIND_LABEL = { auto: 'Autosave', manual: 'Saved version', 'pre-restore': 'Before a restore' } as const;

/**
 * Server-side history (snapshots of the CRDT). Restoring is forward-only:
 * the server applies the old text as a new edit, so it merges with whatever
 * collaborators are typing and can itself be undone.
 */
export function VersionsScreen({ route, navigation }: ScreenProps<'Versions'>) {
  const { documentId } = route.params;
  const { api } = useServices();
  const { colors } = useTheme();
  const role = useAppSelector(s => selectDocumentById(s, documentId)?.role);
  const versions = useResource(() => api.listVersions(documentId), [api, documentId]);
  const [selected, setSelected] = useState<VersionDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const canEdit = role === 'owner' || role === 'editor';

  async function open(v: VersionSummary) {
    try {
      setSelected(await api.getVersion(documentId, v.id));
    } catch (err) {
      Alert.alert('Could not open version', describeError(err));
    }
  }

  async function pin() {
    setBusy(true);
    try {
      const v = await api.createVersion(documentId);
      versions.setData(prev => [v, ...(prev ?? [])]);
    } catch (err) {
      Alert.alert('Version not saved', describeError(err));
    } finally {
      setBusy(false);
    }
  }

  function restore(v: VersionDetail) {
    Alert.alert('Restore this version?', 'The current text is saved as a version first, so you can undo this.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Restore',
        onPress: async () => {
          try {
            await api.restoreVersion(documentId, v.id);
            navigation.goBack();
          } catch (err) {
            Alert.alert('Not restored', describeError(err));
          }
        },
      },
    ]);
  }

  if (selected) {
    return (
      <ScreenScroll>
        <AppText variant="label" tone="faint">
          {KIND_LABEL[selected.kind]} · {formatRelativeTime(selected.createdAt)}
        </AppText>
        <AppText variant="title" style={styles.previewTitle}>
          {selected.title || 'Untitled'}
        </AppText>
        <AppText variant="body" selectable>
          {selected.body || ' '}
        </AppText>
        <View style={styles.actions}>
          {canEdit ? <Button title="Restore this version" onPress={() => restore(selected)} /> : null}
          <Button title="Back to history" kind="plain" onPress={() => setSelected(null)} style={styles.back} />
        </View>
      </ScreenScroll>
    );
  }

  return (
    <ScreenScroll>
      {versions.error ? (
        <Banner tone="danger" message={versions.error} action={{ label: 'Retry', onPress: versions.reload }} style={styles.banner} />
      ) : null}
      {canEdit ? <Button title="Save current version" kind="secondary" onPress={pin} loading={busy} style={styles.pin} /> : null}
      {versions.loading && !versions.data ? <ActivityIndicator color={colors.textFaint} /> : null}
      {versions.data ? (
        <Section
          title="History"
          footer="Versions are kept on the server. Autosaves happen as the document grows."
        >
          {versions.data.length === 0 ? (
            <View style={styles.none}>
              <AppText variant="callout" tone="muted">
                No versions yet.
              </AppText>
            </View>
          ) : (
            versions.data.map(v => (
              <Row
                key={v.id}
                title={v.label ?? KIND_LABEL[v.kind]}
                subtitle={new Date(v.createdAt).toLocaleString()}
                value={formatRelativeTime(v.createdAt)}
                onPress={() => open(v)}
              />
            ))
          )}
        </Section>
      ) : null}
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  banner: { marginBottom: 16 },
  pin: { marginBottom: 24 },
  none: { padding: 16 },
  previewTitle: { marginTop: 8, marginBottom: 16 },
  actions: { marginTop: 32 },
  back: { marginTop: 8 },
});
