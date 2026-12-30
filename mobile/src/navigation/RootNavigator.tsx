import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useRef } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { EditorScreen } from '../editor/EditorScreen';
import { AuthScreen } from '../screens/auth/AuthScreen';
import { DocumentListScreen } from '../screens/documents/DocumentListScreen';
import { InviteScreen } from '../screens/invite/InviteScreen';
import { SessionsScreen } from '../screens/sessions/SessionsScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { ShareScreen } from '../screens/share/ShareScreen';
import { VersionsScreen } from '../screens/versions/VersionsScreen';
import { deepLinkConsumed, deepLinkDeferred } from '../store/authSlice';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { useTheme } from '../theme/ThemeProvider';
import { type DeepLink, parseDeepLink } from './deepLinks';
import type { RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

export function RootNavigator() {
  const theme = useTheme();
  const status = useAppSelector(s => s.auth.status);
  const pendingLink = useAppSelector(s => s.auth.pendingDeepLink);
  const dispatch = useAppDispatch();
  const ready = useRef(false);

  const follow = useCallback((link: DeepLink) => {
    if (!navigationRef.isReady()) return false;
    if (link.kind === 'invite') navigationRef.navigate('Invite', { token: link.token });
    else navigationRef.navigate('Editor', { documentId: link.documentId });
    return true;
  }, []);

  // Every incoming link is parked in the store first. If the user isn't
  // signed in, it waits there through sign-in; then the effect below follows it.
  useEffect(() => {
    const handle = (url: string | null | undefined) => {
      const link = parseDeepLink(url);
      if (link) dispatch(deepLinkDeferred(link));
    };
    void Linking.getInitialURL().then(handle);
    const sub = Linking.addEventListener('url', e => handle(e.url));
    return () => sub.remove();
  }, [dispatch]);

  useEffect(() => {
    if (status === 'signedIn' && pendingLink && ready.current && follow(pendingLink)) {
      dispatch(deepLinkConsumed());
    }
  }, [status, pendingLink, follow, dispatch]);

  if (status === 'restoring') {
    return (
      <View style={[styles.splash, { backgroundColor: theme.colors.background }]}>
        <ActivityIndicator color={theme.colors.textFaint} />
      </View>
    );
  }

  const header = {
    headerShadowVisible: false,
    headerStyle: { backgroundColor: theme.colors.background },
    headerTintColor: theme.colors.accent,
    headerTitleStyle: { color: theme.colors.text, fontWeight: '600' as const },
    contentStyle: { backgroundColor: theme.colors.background },
  };

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={theme.navigation}
      onReady={() => {
        ready.current = true;
        if (status === 'signedIn' && pendingLink && follow(pendingLink)) dispatch(deepLinkConsumed());
      }}
    >
      <Stack.Navigator screenOptions={header}>
        {status === 'signedIn' ? (
          <>
            <Stack.Screen name="Documents" component={DocumentListScreen} options={{ headerShown: false, title: 'Documents' }} />
            <Stack.Screen name="Editor" component={EditorScreen} options={{ title: '', headerBackTitle: 'Documents' }} />
            <Stack.Group screenOptions={{ presentation: 'modal' }}>
              <Stack.Screen name="Share" component={ShareScreen} options={{ title: 'Share' }} />
              <Stack.Screen name="Invite" component={InviteScreen} options={{ title: 'Invitation' }} />
            </Stack.Group>
            <Stack.Screen name="Versions" component={VersionsScreen} options={{ title: 'Version history' }} />
            <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
            <Stack.Screen name="Sessions" component={SessionsScreen} options={{ title: 'Devices' }} />
          </>
        ) : (
          <Stack.Screen name="Auth" component={AuthScreen} options={{ headerShown: false, animationTypeForReplace: 'pop' }} />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
