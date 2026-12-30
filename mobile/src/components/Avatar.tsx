import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { AppText } from './AppText';

export interface AvatarPerson {
  id: string | number;
  displayName: string;
  avatarColor: string;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? '' : '';
  return (first + last).toUpperCase();
}

export function Avatar({ person, size = 28, ring }: { person: AvatarPerson; size?: number; ring?: string }) {
  return (
    <View
      accessibilityLabel={person.displayName}
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: person.avatarColor,
          borderColor: ring ?? 'transparent',
          borderWidth: ring ? 2 : 0,
        },
      ]}
    >
      <AppText style={[styles.initials, { fontSize: size * 0.38, lineHeight: size * 0.5 }]}>
        {initials(person.displayName)}
      </AppText>
    </View>
  );
}

/** Overlapping avatars, "+3" when there are more than `max`. */
export function AvatarStack({
  people,
  total,
  max = 3,
  size = 24,
}: {
  people: AvatarPerson[];
  total?: number;
  max?: number;
  size?: number;
}) {
  const { colors } = useTheme();
  const shown = people.slice(0, max);
  const extra = (total ?? people.length) - shown.length;
  return (
    <View style={styles.stack} accessibilityLabel={`${total ?? people.length} people`}>
      {shown.map((p, i) => (
        <View key={p.id} style={{ marginLeft: i === 0 ? 0 : -size * 0.3 }}>
          <Avatar person={p} size={size} ring={colors.surface} />
        </View>
      ))}
      {extra > 0 ? (
        <AppText variant="caption" tone="muted" style={styles.extra}>
          +{extra}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { alignItems: 'center', justifyContent: 'center' },
  initials: { color: '#FFFFFF', fontWeight: '600' },
  stack: { flexDirection: 'row', alignItems: 'center' },
  extra: { marginLeft: 6 },
});
