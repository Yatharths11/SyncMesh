import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { shallowEqual } from 'react-redux';
import { AppText } from '../../components/AppText';
import { Avatar } from '../../components/Avatar';
import { Banner, EmptyState, SegmentedControl } from '../../components/Layout';
import { Button } from '../../components/Button';
import type { ScreenProps } from '../../navigation/types';
import {
  createDocument,
  deleteDocument,
  type DocumentItem,
  fetchDocuments,
  type ListKind,
  searchCleared,
  searchDocuments,
  selectList,
} from '../../store/documentsSlice';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { selectTotalPending } from '../../store/syncSlice';
import { useTheme } from '../../theme/ThemeProvider';
import { DocumentRow } from './DocumentRow';

export function DocumentListScreen({ navigation }: ScreenProps<'Documents'>) {
  const dispatch = useAppDispatch();
  const insets = useSafeAreaInsets();
  const { colors, radii, typography } = useTheme();
  const user = useAppSelector(s => s.auth.user)!;
  const connection = useAppSelector(s => s.sync.connection);
  const totalPending = useAppSelector(selectTotalPending);
  const pending = useAppSelector(s => s.sync.pending);

  const [list, setList] = useState<ListKind>('updated');
  const [query, setQuery] = useState('');
  const listState = useAppSelector(s => s.documents.lists[list]);
  const items = useAppSelector(s => selectList(s, list), shallowEqual);
  const search = useAppSelector(s => s.documents.search);
  const searchItems = useAppSelector(s =>
    s.documents.search.ids.map(id => s.documents.entities[id]).filter((d): d is DocumentItem => !!d),
    shallowEqual,
  );
  const searching = query.trim().length > 0;

  // Debounced search; clears back to the list when the field is emptied.
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      dispatch(searchCleared());
      return;
    }
    const t = setTimeout(() => void dispatch(searchDocuments(q)), 250);
    return () => clearTimeout(t);
  }, [query, dispatch]);

  const open = useCallback(
    (doc: DocumentItem) => navigation.navigate('Editor', { documentId: doc.id }),
    [navigation],
  );

  const onLongPress = useCallback(
    (doc: DocumentItem) => {
      const buttons: Parameters<typeof Alert.alert>[2] = [{ text: 'Open', onPress: () => open(doc) }];
      if (doc.role !== 'viewer' && !doc.localOnly) {
        buttons.push({ text: 'Share…', onPress: () => navigation.navigate('Share', { documentId: doc.id }) });
      }
      if (doc.role === 'owner') {
        buttons.push({
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            Alert.alert('Delete this document?', 'It will be removed for everyone it is shared with.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => {
                  const res = await dispatch(deleteDocument(doc.id));
                  if (res.meta.requestStatus === 'rejected') Alert.alert('Not deleted', String(res.payload));
                },
              },
            ]),
        });
      }
      buttons.push({ text: 'Cancel', style: 'cancel' });
      Alert.alert(doc.title || 'Untitled', undefined, buttons);
    },
    [dispatch, navigation, open],
  );

  const create = useCallback(async () => {
    const res = await dispatch(createDocument());
    if (createDocument.fulfilled.match(res)) {
      navigation.navigate('Editor', { documentId: res.payload.id, isNew: true });
    }
  }, [dispatch, navigation]);

  const data = searching ? searchItems : items;
  const statusLine = useMemo(() => {
    if (connection === 'online') return null;
    if (totalPending > 0) return `Offline · ${totalPending} unsynced ${totalPending === 1 ? 'edit' : 'edits'} saved on this device`;
    return connection === 'connecting' ? 'Connecting…' : 'Offline · new edits are saved on this device';
  }, [connection, totalPending]);

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
      <View style={styles.titleRow}>
        <AppText variant="display" accessibilityRole="header">
          Documents
        </AppText>
        <Pressable
          onPress={() => navigation.navigate('Settings')}
          accessibilityRole="button"
          accessibilityLabel="Settings"
          hitSlop={10}
        >
          <Avatar person={user} size={34} />
        </Pressable>
      </View>
      {statusLine ? (
        <Animated.View entering={FadeIn.duration(250)} exiting={FadeOut.duration(250)} style={styles.statusLine}>
          <View style={[styles.statusDot, { backgroundColor: colors.status.offline }]} />
          <AppText variant="footnote" tone="muted">
            {statusLine}
          </AppText>
        </Animated.View>
      ) : null}
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search"
        placeholderTextColor={colors.textFaint}
        selectionColor={colors.accent}
        clearButtonMode="while-editing"
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel="Search documents"
        style={[
          styles.search,
          typography.callout,
          { backgroundColor: colors.surfaceMuted, color: colors.text, borderRadius: radii.md },
        ]}
      />
      {searching ? (
        search.source === 'device' && search.status === 'ready' ? (
          <AppText variant="footnote" tone="faint" style={styles.searchNote}>
            Offline: searching documents saved on this device.
          </AppText>
        ) : null
      ) : (
        <View style={styles.segments}>
          <SegmentedControl
            options={[
              { value: 'updated', label: 'All' },
              { value: 'recent', label: 'Recent' },
            ]}
            value={list}
            onChange={setList}
          />
        </View>
      )}
      {!searching && listState.error && data.length > 0 ? (
        <Banner message={listState.error} style={styles.listBanner} />
      ) : null}
    </View>
  );

  const empty = searching ? (
    search.status === 'loading' ? null : (
      <EmptyState title="No matches" message={`Nothing titled “${query.trim()}”.`} />
    )
  ) : listState.status === 'loading' ? (
    <ActivityIndicator style={styles.loading} color={colors.textFaint} />
  ) : listState.status === 'error' ? (
    <EmptyState title="Can't load documents" message={listState.error ?? ''}>
      <Button title="Try again" kind="secondary" onPress={() => dispatch(fetchDocuments({ list }))} />
    </EmptyState>
  ) : list === 'recent' ? (
    <EmptyState title="Nothing recent" message="Documents you open will show up here." />
  ) : (
    <EmptyState title="A blank page" message="Create your first document. It works offline, too.">
      <Button title="New document" onPress={create} />
    </EmptyState>
  );

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      <FlatList
        data={data}
        keyExtractor={d => d.id}
        renderItem={({ item }) => (
          <DocumentRow
            doc={item}
            pendingEdits={pending[item.id] ?? 0}
            currentUserId={user.id}
            onPress={open}
            onLongPress={onLongPress}
          />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={empty ?? undefined}
        ListFooterComponent={
          listState.status === 'loadingMore' ? (
            <ActivityIndicator style={styles.more} color={colors.textFaint} />
          ) : undefined
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (!searching && list === 'updated') void dispatch(fetchDocuments({ list, more: true }));
        }}
        refreshControl={
          <RefreshControl
            refreshing={false}
            onRefresh={() => void dispatch(fetchDocuments({ list }))}
            tintColor={colors.textFaint}
          />
        }
      />
      <Pressable
        onPress={create}
        accessibilityRole="button"
        accessibilityLabel="New document"
        style={({ pressed }) => [
          styles.fab,
          {
            bottom: insets.bottom + 20,
            backgroundColor: pressed ? colors.accentPressed : colors.accent,
            borderRadius: radii.pill,
          },
        ]}
      >
        <View style={styles.plus}>
          <View style={[styles.plusBar, { backgroundColor: colors.onAccent }]} />
          <View style={[styles.plusBar, styles.plusBarVertical, { backgroundColor: colors.onAccent }]} />
        </View>
        <AppText variant="headline" tone="onAccent">
          New
        </AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { paddingHorizontal: 20, paddingBottom: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statusLine: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  statusDot: { width: 7, height: 7, borderRadius: 4, marginRight: 8 },
  search: { marginTop: 18, paddingHorizontal: 14, paddingVertical: 10 },
  searchNote: { marginTop: 10 },
  segments: { marginTop: 14 },
  listBanner: { marginTop: 12 },
  loading: { marginTop: 80 },
  more: { marginVertical: 20 },
  fab: {
    position: 'absolute',
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  plus: { width: 14, height: 14, marginRight: 8, alignItems: 'center', justifyContent: 'center' },
  plusBar: { position: 'absolute', width: 14, height: 2, borderRadius: 1 },
  plusBarVertical: { transform: [{ rotate: '90deg' }] },
});
