import React, { useState } from 'react';
import { ActivityIndicator, Alert, Share, StyleSheet, View } from 'react-native';
import { useServices } from '../../app/ServicesContext';
import type { CreatedShareLink, InviteRole, Member } from '../../api/types';
import { AppText } from '../../components/AppText';
import { Avatar } from '../../components/Avatar';
import { Button } from '../../components/Button';
import { Banner, Row, ScreenScroll, Section, SegmentedControl } from '../../components/Layout';
import { TextField } from '../../components/TextField';
import { describeError, useResource } from '../../components/useResource';
import type { ScreenProps } from '../../navigation/types';
import { selectDocumentById } from '../../store/documentsSlice';
import { useAppSelector } from '../../store/hooks';
import { useTheme } from '../../theme/ThemeProvider';
import { formatRelativeTime } from '../../utils/time';

const ROLE_LABEL = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' } as const;
const ROLE_OPTIONS: Array<{ value: InviteRole; label: string }> = [
  { value: 'editor', label: 'Can edit' },
  { value: 'viewer', label: 'Can view' },
];

export function ShareScreen({ route, navigation }: ScreenProps<'Share'>) {
  const { documentId } = route.params;
  const { api } = useServices();
  const { colors } = useTheme();
  const me = useAppSelector(s => s.auth.user)!;
  const doc = useAppSelector(s => selectDocumentById(s, documentId));
  const isOwner = doc?.role === 'owner';

  const members = useResource(() => api.listMembers(documentId), [api, documentId]);
  const links = useResource(() => api.listShareLinks(documentId), [api, documentId]);

  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<InviteRole>('editor');
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const [linkRole, setLinkRole] = useState<InviteRole>('viewer');
  const [creating, setCreating] = useState(false);
  const [freshLink, setFreshLink] = useState<CreatedShareLink | null>(null);

  async function invite() {
    setInviting(true);
    setInviteError(null);
    try {
      const member = await api.addMember(documentId, email.trim(), inviteRole);
      members.setData(prev => [...(prev ?? []).filter(m => m.id !== member.id), member]);
      setEmail('');
    } catch (err) {
      setInviteError(describeError(err));
    } finally {
      setInviting(false);
    }
  }

  async function createLink() {
    setCreating(true);
    try {
      const link = await api.createShareLink(documentId, { role: linkRole, expiresInHours: 24 * 7 });
      setFreshLink(link);
      links.setData(prev => [link, ...(prev ?? [])]);
      await Share.share({ message: `Join me on SyncMesh: ${link.url}`, url: link.url });
    } catch (err) {
      Alert.alert('Could not create link', describeError(err));
    } finally {
      setCreating(false);
    }
  }

  function manageMember(member: Member) {
    if (member.role === 'owner') return;
    const self = member.id === me.id;
    const buttons: Parameters<typeof Alert.alert>[2] = [];
    if (isOwner) {
      for (const role of ['editor', 'viewer'] as const) {
        if (member.role !== role) {
          buttons.push({
            text: ROLE_LABEL[role],
            onPress: () =>
              act(async () => {
                await api.updateMember(documentId, member.id, role);
                members.setData(prev => prev?.map(m => (m.id === member.id ? { ...m, role } : m)) ?? null);
              }),
          });
        }
      }
    }
    if (isOwner || self) {
      buttons.push({
        text: self ? 'Leave document' : 'Remove',
        style: 'destructive',
        onPress: () =>
          act(async () => {
            await api.removeMember(documentId, member.id);
            if (self) navigation.popToTop();
            else members.setData(prev => prev?.filter(m => m.id !== member.id) ?? null);
          }),
      });
    }
    if (buttons.length === 0) return;
    buttons.push({ text: 'Cancel', style: 'cancel' });
    Alert.alert(member.displayName, member.email, buttons);
  }

  function revokeLink(id: string) {
    Alert.alert('Revoke this link?', 'People who already joined keep their access.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: () =>
          act(async () => {
            await api.revokeShareLink(documentId, id);
            links.setData(prev => prev?.filter(l => l.id !== id) ?? null);
            if (freshLink?.id === id) setFreshLink(null);
          }),
      },
    ]);
  }

  return (
    <ScreenScroll>
      <AppText variant="title" style={styles.heading}>
        {doc?.title || 'Untitled'}
      </AppText>

      <Section title="Invite by email" footer="They need a SyncMesh account. The document appears in their list right away.">
        <View style={styles.inviteBox}>
          <TextField
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            error={inviteError}
          />
          <SegmentedControl options={ROLE_OPTIONS} value={inviteRole} onChange={setInviteRole} />
          <Button title="Invite" onPress={invite} loading={inviting} disabled={!email.includes('@')} style={styles.inviteButton} />
        </View>
      </Section>

      <Section title="Invite link" footer="Anyone with the link can join with the access you choose. Links expire after 7 days.">
        <View style={styles.inviteBox}>
          <SegmentedControl options={ROLE_OPTIONS} value={linkRole} onChange={setLinkRole} />
          <Button title="Create and share link" kind="secondary" onPress={createLink} loading={creating} style={styles.inviteButton} />
          {freshLink ? (
            <AppText variant="footnote" tone="muted" selectable style={styles.linkText}>
              {freshLink.url}
            </AppText>
          ) : null}
        </View>
        {(links.data ?? []).map(l => (
          <Row
            key={l.id}
            title={`${ROLE_LABEL[l.role]} link`}
            subtitle={[
              `Created ${formatRelativeTime(l.createdAt)}`,
              `${l.useCount} joined`,
              l.expiresAt ? `expires ${new Date(l.expiresAt).toLocaleDateString()}` : 'never expires',
            ].join(' · ')}
            value="Revoke"
            onPress={() => revokeLink(l.id)}
          />
        ))}
      </Section>

      <Section title="People with access">
        {members.loading && !members.data ? <ActivityIndicator style={styles.loading} color={colors.textFaint} /> : null}
        {(members.data ?? []).map(m => (
          <Row
            key={m.id}
            left={<Avatar person={m} size={32} />}
            title={m.id === me.id ? `${m.displayName} (you)` : m.displayName}
            subtitle={m.email}
            value={ROLE_LABEL[m.role]}
            onPress={m.role !== 'owner' && (isOwner || m.id === me.id) ? () => manageMember(m) : undefined}
          />
        ))}
      </Section>
      {members.error ? <Banner tone="danger" message={members.error} action={{ label: 'Retry', onPress: members.reload }} /> : null}
    </ScreenScroll>
  );
}

async function act(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (err) {
    Alert.alert('That didn’t work', describeError(err));
  }
}

const styles = StyleSheet.create({
  heading: { marginBottom: 20 },
  inviteBox: { padding: 16 },
  inviteButton: { marginTop: 14 },
  linkText: { marginTop: 12 },
  loading: { padding: 16 },
});
