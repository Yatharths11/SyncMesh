import React, { useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
import { useServices } from '../../app/ServicesContext';
import { AppText } from '../../components/AppText';
import { Avatar } from '../../components/Avatar';
import { Button } from '../../components/Button';
import { Row, ScreenScroll, Section, SegmentedControl } from '../../components/Layout';
import { TextField } from '../../components/TextField';
import { describeError } from '../../components/useResource';
import { API_URL } from '../../config';
import type { ScreenProps } from '../../navigation/types';
import { signOut, userUpdated } from '../../store/authSlice';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { presenceToggled, saveSettings, type ThemePreference, themeChanged } from '../../store/settingsSlice';
import { selectTotalPending } from '../../store/syncSlice';
import { useTheme } from '../../theme/ThemeProvider';

export function SettingsScreen({ navigation }: ScreenProps<'Settings'>) {
  const dispatch = useAppDispatch();
  const { api } = useServices();
  const { colors } = useTheme();
  const user = useAppSelector(s => s.auth.user)!;
  const settings = useAppSelector(s => s.settings);
  const connection = useAppSelector(s => s.sync.connection);
  const pending = useAppSelector(selectTotalPending);
  const [name, setName] = useState(user.displayName);
  const [saving, setSaving] = useState(false);

  async function saveName() {
    setSaving(true);
    try {
      dispatch(userUpdated(await api.updateProfile(name.trim())));
    } catch (err) {
      Alert.alert('Name not saved', describeError(err));
    } finally {
      setSaving(false);
    }
  }

  function confirmSignOut() {
    const warning =
      pending > 0
        ? `${pending} ${pending === 1 ? 'edit has' : 'edits have'} not reached the server yet and will be lost. Connect to the internet first to keep ${pending === 1 ? 'it' : 'them'}.`
        : 'Documents saved on this device will be removed from it.';
    Alert.alert('Sign out?', warning, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void dispatch(signOut()) },
    ]);
  }

  function setTheme(theme: ThemePreference) {
    dispatch(themeChanged(theme));
    void dispatch(saveSettings());
  }

  return (
    <ScreenScroll>
      <View style={styles.profile}>
        <Avatar person={{ ...user, displayName: name || user.displayName }} size={56} />
        <View style={styles.profileText}>
          <AppText variant="title">{user.displayName}</AppText>
          <AppText variant="footnote" tone="muted">
            {user.email}
          </AppText>
        </View>
      </View>

      <Section title="Profile">
        <View style={styles.box}>
          <TextField label="Display name" value={name} onChangeText={setName} hint="Collaborators see this next to your cursor." />
          <Button
            title="Save name"
            kind="secondary"
            onPress={saveName}
            loading={saving}
            disabled={name.trim().length === 0 || name.trim() === user.displayName}
          />
        </View>
      </Section>

      <Section title="Appearance">
        <View style={styles.box}>
          <SegmentedControl
            options={[
              { value: 'system', label: 'System' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
            value={settings.theme}
            onChange={setTheme}
          />
        </View>
        <Row
          title="Show collaborators' cursors"
          right={
            <Switch
              value={settings.showPresence}
              onValueChange={v => {
                dispatch(presenceToggled(v));
                void dispatch(saveSettings());
              }}
              trackColor={{ true: colors.accent, false: colors.borderStrong }}
            />
          }
        />
      </Section>

      <Section title="Account">
        <Row title="Devices" subtitle="See where you're signed in and sign out remotely" onPress={() => navigation.navigate('Sessions')} />
        <Row title="Sign out" destructive onPress={confirmSignOut} />
      </Section>

      <Section title="Sync" footer={`Server: ${API_URL}`}>
        <Row title="Connection" value={{ online: 'Online', connecting: 'Connecting…', offline: 'Offline' }[connection]} />
        <Row title="Edits waiting to sync" value={String(pending)} />
      </Section>
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', marginBottom: 28 },
  profileText: { marginLeft: 16, flex: 1 },
  box: { padding: 16 },
});
