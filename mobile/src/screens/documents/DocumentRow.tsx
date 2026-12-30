import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { AppText } from '../../components/AppText';
import { AvatarStack } from '../../components/Avatar';
import type { DocumentItem } from '../../store/documentsSlice';
import { useTheme } from '../../theme/ThemeProvider';
import { editedLabel } from '../../utils/time';

export const titleTransitionTag = (id: string) => `doc-title-${id}`;

interface Props {
  doc: DocumentItem;
  pendingEdits: number;
  currentUserId: string;
  onPress: (doc: DocumentItem) => void;
  onLongPress: (doc: DocumentItem) => void;
}

/** A notes-app style card: serif title, two-line preview, when and with whom. */
export const DocumentRow = memo(function DocumentRowImpl({ doc, pendingEdits, currentUserId, onPress, onLongPress }: Props) {
  const { colors, radii, typography } = useTheme();
  const sharedBy = doc.owner.id !== currentUserId ? doc.owner.displayName : null;
  const others = doc.members.filter(m => m.id !== currentUserId);

  return (
    <Pressable
      onPress={() => onPress(doc)}
      onLongPress={() => onLongPress(doc)}
      accessibilityRole="button"
      accessibilityHint="Opens the document. Long press for more actions."
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: pressed ? colors.surfaceMuted : colors.surface, borderRadius: radii.lg },
      ]}
    >
      {/* Shares a tag with the editor's title: the title glides into place on open. */}
      <Animated.View sharedTransitionTag={titleTransitionTag(doc.id)}>
        <AppText
          numberOfLines={1}
          style={[typography.rowTitle, { color: doc.title ? colors.text : colors.textFaint }]}
        >
          {doc.title || 'Untitled'}
        </AppText>
      </Animated.View>
      {doc.preview ? (
        <AppText variant="callout" tone="muted" numberOfLines={2} style={styles.preview}>
          {doc.preview}
        </AppText>
      ) : null}

      <View style={styles.meta}>
        <View style={styles.metaText}>
          <AppText variant="caption" tone="faint" numberOfLines={1}>
            {editedLabel(doc.updatedAt)}
            {sharedBy ? ` · from ${sharedBy}` : ''}
            {doc.role === 'viewer' ? ' · view only' : ''}
          </AppText>
          {doc.localOnly || pendingEdits > 0 ? (
            <View style={styles.pending}>
              <View style={[styles.dot, { backgroundColor: colors.status.syncing }]} />
              <AppText variant="caption" style={{ color: colors.status.syncing }}>
                {doc.localOnly ? 'Only on this device' : `${pendingEdits} unsynced ${pendingEdits === 1 ? 'edit' : 'edits'}`}
              </AppText>
            </View>
          ) : null}
        </View>
        {others.length > 0 ? (
          <AvatarStack
            people={others.map(m => ({ id: m.id, displayName: m.displayName, avatarColor: m.avatarColor }))}
            total={doc.memberCount - 1}
            size={22}
          />
        ) : null}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 10, paddingHorizontal: 18, paddingVertical: 16 },
  preview: { marginTop: 6 },
  meta: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  metaText: { flex: 1, marginRight: 8 },
  pending: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  dot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
});
