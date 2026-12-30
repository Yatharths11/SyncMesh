import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, type TextInputInstance, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Banner, ScreenScroll } from '../../components/Layout';
import { TextField } from '../../components/TextField';
import { login, register, signOutReasonSeen } from '../../store/authSlice';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { useTheme } from '../../theme/ThemeProvider';

type Mode = 'signIn' | 'signUp';

const REASONS = {
  revoked: 'You were signed out from another device.',
  expired: 'Your session expired. Please sign in again.',
} as const;

export function AuthScreen() {
  const dispatch = useAppDispatch();
  const { colors } = useTheme();
  const reason = useAppSelector(s => s.auth.signOutReason);
  const pendingLink = useAppSelector(s => s.auth.pendingDeepLink);

  const [mode, setMode] = useState<Mode>('signIn');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  const passwordProblem =
    mode === 'signUp' && password.length > 0
      ? password.length < 10
        ? 'At least 10 characters'
        : !/[A-Za-z]/.test(password) || !/\d/.test(password)
          ? 'Use at least one letter and one number'
          : null
      : null;
  const canSubmit =
    email.includes('@') && password.length > 0 && !passwordProblem && (mode === 'signIn' || name.trim().length > 0);

  async function submit() {
    if (!canSubmit || busy) return;
    setBusy(true);
    setError(null);
    if (reason) dispatch(signOutReasonSeen());
    const action =
      mode === 'signIn'
        ? await dispatch(login({ email, password }))
        : await dispatch(register({ email, password, displayName: name.trim() }));
    if (action.meta.requestStatus === 'rejected') {
      setError((action.payload as string | undefined) ?? 'Something went wrong.');
      setBusy(false);
    }
    // On success the navigator swaps this screen out.
  }

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScreenScroll contentContainerStyle={styles.content}>
          <View style={styles.brand}>
            <View style={[styles.mark, { backgroundColor: colors.accent }]}>
              <View style={[styles.markInner, { borderColor: colors.onAccent }]} />
            </View>
            <AppText variant="display">SyncMesh</AppText>
            <AppText variant="callout" tone="muted" style={styles.tagline}>
              Write together. Keep writing offline.
            </AppText>
          </View>

          {pendingLink ? (
            <Banner tone="accent" message="Sign in to open the document you were invited to." style={styles.banner} />
          ) : reason && reason !== 'user' ? (
            <Banner message={REASONS[reason]} style={styles.banner} />
          ) : null}

          {mode === 'signUp' ? (
            <TextField
              label="Name"
              value={name}
              onChangeText={setName}
              autoComplete="name"
              textContentType="name"
              returnKeyType="next"
              onSubmitEditing={() => emailRef.current?.focus()}
              hint="Shown to people you write with."
            />
          ) : null}
          <TextField
            ref={emailRef}
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
          <TextField
            ref={passwordRef}
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
            textContentType={mode === 'signIn' ? 'password' : 'newPassword'}
            returnKeyType="go"
            onSubmitEditing={submit}
            error={passwordProblem}
            hint={mode === 'signUp' ? '10 or more characters, with a letter and a number.' : undefined}
          />

          {error ? (
            <AppText variant="footnote" tone="danger" style={styles.error} accessibilityLiveRegion="polite">
              {error}
            </AppText>
          ) : null}

          <Button
            title={mode === 'signIn' ? 'Sign in' : 'Create account'}
            onPress={submit}
            disabled={!canSubmit}
            loading={busy}
          />

          <Pressable
            style={styles.switch}
            onPress={() => {
              setMode(mode === 'signIn' ? 'signUp' : 'signIn');
              setError(null);
            }}
            accessibilityRole="button"
          >
            <AppText variant="callout" tone="muted">
              {mode === 'signIn' ? 'New here? ' : 'Already have an account? '}
              <AppText variant="callout" tone="accent" style={styles.switchAction}>
                {mode === 'signIn' ? 'Create an account' : 'Sign in'}
              </AppText>
            </AppText>
          </Pressable>
        </ScreenScroll>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 56, maxWidth: 480, width: '100%', alignSelf: 'center' },
  brand: { marginBottom: 36 },
  mark: { width: 36, height: 36, borderRadius: 10, marginBottom: 20, alignItems: 'center', justifyContent: 'center' },
  markInner: { width: 16, height: 16, borderRadius: 8, borderWidth: 2 },
  tagline: { marginTop: 6 },
  banner: { marginBottom: 20 },
  error: { marginBottom: 14 },
  switch: { alignItems: 'center', paddingVertical: 20 },
  switchAction: { fontWeight: '600' },
});
