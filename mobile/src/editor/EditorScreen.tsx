import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, type TextInputInstance, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useServices } from '../app/ServicesContext';
import { AppText } from '../components/AppText';
import { Banner } from '../components/Layout';
import type { ScreenProps } from '../navigation/types';
import { titleTransitionTag } from '../screens/documents/DocumentRow';
import { BODY_KEY, derivePreview, TITLE_KEY } from '../sync/documentSchema';
import {
  contentChanged,
  deleteDocument,
  markOpened,
  removed,
  roleChanged,
  selectDocumentById,
} from '../store/documentsSlice';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { selectDocumentSync } from '../store/syncSlice';
import { READING_WIDTH } from '../theme/tokens';
import { useTheme } from '../theme/ThemeProvider';
import { CollaborativeBody } from './CollaborativeBody';
import { type Collaborator, collaborators, encodeCursor, type RemoteCursor, remoteCursors } from './presence';
import { SyncStatusPill } from './SyncStatusPill';
import { useCollaborativeText } from './useCollaborativeText';
import { useDocumentSession } from './useDocumentSession';

export function EditorScreen({ route, navigation }: ScreenProps<'Editor'>) {
  const { documentId, isNew } = route.params;
  const dispatch = useAppDispatch();
  const services = useServices();
  const { colors, typography } = useTheme();
  const user = useAppSelector(s => s.auth.user)!;
  const showPresence = useAppSelector(s => s.settings.showPresence);
  const entity = useAppSelector(s => selectDocumentById(s, documentId));
  const syncState = useAppSelector(s => selectDocumentSync(s, documentId));
  const sync = useDocumentSession(documentId);

  const titleText = sync ? sync.doc.getText(TITLE_KEY) : null;
  const bodyText = sync ? sync.doc.getText(BODY_KEY) : null;
  const title = useCollaborativeText(titleText);
  const body = useCollaborativeText(bodyText, sel => {
    if (sync && bodyText) sync.setPresence({ cursor: encodeCursor(bodyText, sel.start, sel.end) });
  });

  const role = syncState?.role ?? entity?.role ?? 'viewer';
  const canEdit = role !== 'viewer' && syncState?.problem !== 'unavailable';
  const bodyRef = useRef<TextInputInstance>(null);
  const titleRef = useRef<TextInputInstance>(null);

  // ---------------------------------------------------------------- presence
  const [cursors, setCursors] = useState<RemoteCursor[]>([]);
  const [people, setPeople] = useState<Collaborator[]>([]);
  useEffect(() => {
    if (!sync || !bodyText) return;
    sync.setPresence({ user: { id: user.id, name: user.displayName, color: user.avatarColor }, cursor: null });
    const refresh = () => {
      setCursors(remoteCursors(sync.awareness, bodyText));
      setPeople(collaborators(sync.awareness, user.id));
    };
    refresh();
    sync.awareness.on('change', refresh);
    return () => sync.awareness.off('change', refresh);
  }, [sync, bodyText, user.id, user.displayName, user.avatarColor]);
  // Remote cursors are relative positions: re-resolve them when the text moves.
  useEffect(() => {
    if (sync && bodyText) setCursors(remoteCursors(sync.awareness, bodyText));
  }, [body.value, sync, bodyText]);

  // ---------------------------------------------------------- list metadata
  useEffect(() => {
    void dispatch(markOpened(documentId));
  }, [dispatch, documentId]);
  useEffect(() => {
    if (!sync) return;
    const t = setTimeout(
      () => dispatch(contentChanged({ id: documentId, title: title.value.trim(), preview: derivePreview(body.value) })),
      500,
    );
    return () => clearTimeout(t);
  }, [dispatch, documentId, sync, title.value, body.value]);
  useEffect(() => {
    if (syncState?.role && entity && syncState.role !== entity.role) {
      dispatch(roleChanged({ id: documentId, role: syncState.role }));
    }
  }, [dispatch, documentId, entity, syncState?.role]);

  useEffect(() => {
    if (isNew && sync) setTimeout(() => titleRef.current?.focus(), 350);
  }, [isNew, sync]);

  // ------------------------------------------------------------------ header
  const showMenu = useCallback(() => {
    const buttons: Parameters<typeof Alert.alert>[2] = [
      { text: 'Version history', onPress: () => navigation.navigate('Versions', { documentId }) },
    ];
    if (role === 'owner') {
      buttons.push({
        text: 'Delete document',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Delete this document?', 'It will be removed for everyone it is shared with.', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete',
              style: 'destructive',
              onPress: async () => {
                const res = await dispatch(deleteDocument(documentId));
                if (res.meta.requestStatus === 'rejected') Alert.alert('Not deleted', String(res.payload));
                else navigation.goBack();
              },
            },
          ]),
      });
    }
    buttons.push({ text: 'Cancel', style: 'cancel' });
    Alert.alert(entity?.title || 'Untitled', undefined, buttons);
  }, [dispatch, documentId, navigation, role, entity?.title]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: () => <SyncStatusPill state={syncState} />,
      headerRight: () => (
        <View style={styles.headerRight}>
          {role !== 'viewer' && !entity?.localOnly ? (
            <HeaderButton label="Share" onPress={() => navigation.navigate('Share', { documentId })} />
          ) : null}
          <HeaderButton label="•••" accessibilityLabel="More actions" onPress={showMenu} />
        </View>
      ),
    });
  }, [navigation, syncState, role, entity?.localOnly, documentId, showMenu]);

  // ---------------------------------------------------------------- problems
  const discard = useCallback(async () => {
    await services.documents.discardLocal(documentId);
    navigation.replace('Editor', { documentId });
  }, [services, documentId, navigation]);
  const removeLocal = useCallback(async () => {
    await services.documents.discardLocal(documentId);
    dispatch(removed(documentId));
    navigation.goBack();
  }, [services, documentId, dispatch, navigation]);

  const problem = syncState?.problem;
  const shownTitle = sync ? title.value : entity?.title ?? '';

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.page}
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      contentInsetAdjustmentBehavior="automatic"
    >
      <View style={styles.column}>
        {problem === 'read-only' ? (
          <Banner
            tone="danger"
            message={`You can only view this document now, so ${syncState?.pendingEdits ?? 0} edits made here can't be saved.`}
            action={{ label: 'Discard them', onPress: discard }}
            style={styles.banner}
          />
        ) : problem === 'unavailable' ? (
          <Banner
            tone="danger"
            message="This document was deleted, or your access was removed."
            action={{ label: 'Remove', onPress: removeLocal }}
            style={styles.banner}
          />
        ) : problem === 'rejected' ? (
          <Banner tone="danger" message="The server rejected a change. Your text is safe on this device." style={styles.banner} />
        ) : role === 'viewer' && sync ? (
          <Banner message="View only. You can read along as others edit." style={styles.banner} />
        ) : null}

        <Animated.View sharedTransitionTag={titleTransitionTag(documentId)}>
          <TextInput
            ref={titleRef}
            value={shownTitle}
            onChangeText={title.onChangeText}
            onSelectionChange={title.onSelectionChange}
            selection={title.selection}
            editable={!!sync && canEdit}
            placeholder="Untitled"
            placeholderTextColor={colors.textFaint}
            selectionColor={colors.accent}
            multiline
            submitBehavior="submit"
            returnKeyType="next"
            onSubmitEditing={() => bodyRef.current?.focus()}
            onFocus={() => sync?.setPresence({ cursor: null })}
            accessibilityLabel="Title"
            style={[typography.title, styles.title, { color: colors.text }]}
          />
        </Animated.View>

        {showPresence && people.length > 0 ? (
          <Animated.View entering={FadeIn.duration(250)} style={styles.presence}>
            {people.map(p => (
              <View key={p.userId} style={styles.person}>
                <View style={[styles.personDot, { backgroundColor: p.color }]} />
                <AppText variant="caption" tone="muted">
                  {p.name}
                </AppText>
              </View>
            ))}
            <AppText variant="caption" tone="faint">
              {people.length === 1 ? 'is here' : 'are here'}
            </AppText>
          </Animated.View>
        ) : (
          <View style={styles.presenceSpacer} />
        )}

        {sync ? (
          <CollaborativeBody
            ref={bodyRef}
            value={body.value}
            onChangeText={body.onChangeText}
            onSelectionChange={body.onSelectionChange}
            selection={body.selection}
            editable={canEdit}
            cursors={showPresence ? cursors : []}
            placeholder={canEdit ? 'Start writing…' : undefined}
          />
        ) : null}
      </View>
    </ScrollView>
  );
}

function HeaderButton({ label, onPress, accessibilityLabel }: { label: string; onPress: () => void; accessibilityLabel?: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} style={styles.headerButton}>
      <AppText variant="callout" tone="accent" style={styles.headerButtonText}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 120 },
  column: { width: '100%', maxWidth: READING_WIDTH, alignSelf: 'center' },
  banner: { marginBottom: 16 },
  title: { fontSize: 28, lineHeight: 34, padding: 0, margin: 0 },
  presence: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 10, marginBottom: 18 },
  presenceSpacer: { height: 20 },
  person: { flexDirection: 'row', alignItems: 'center', marginRight: 10 },
  personDot: { width: 8, height: 8, borderRadius: 4, marginRight: 5 },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  headerButton: { paddingHorizontal: 8, paddingVertical: 4 },
  headerButtonText: { fontWeight: '600' },
});
