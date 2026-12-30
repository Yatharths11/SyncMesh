import React, { useEffect, useState } from 'react';
import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Provider, useStore } from 'react-redux';
import { bootstrap } from './app/bootstrap';
import { startAccountSession, startRuntime } from './app/runtime';
import { ServicesProvider, useServices } from './app/ServicesContext';
import type { AppStore } from './store';
import { RootNavigator } from './navigation/RootNavigator';
import { restoreSession } from './store/authSlice';
import { useAppSelector } from './store/hooks';
import { loadSettings } from './store/settingsSlice';
import { ThemeProvider, useTheme } from './theme/ThemeProvider';

export default function App() {
  // Built once per process (not per render, not per hot reload of a screen).
  const [{ services, store }] = useState(bootstrap);

  useEffect(() => {
    const stop = startRuntime(services, store);
    void store.dispatch(loadSettings());
    void store.dispatch(restoreSession());
    return stop;
  }, [services, store]);

  return (
    <Provider store={store}>
      <ServicesProvider services={services}>
        <SafeAreaProvider>
          <ThemeProvider>
            <SessionLifecycle />
            <ThemedStatusBar />
            <RootNavigator />
          </ThemeProvider>
        </SafeAreaProvider>
      </ServicesProvider>
    </Provider>
  );
}

/** Starts the socket and loads cached data whenever someone is signed in. */
function SessionLifecycle() {
  const services = useServices();
  const store = useStore() as AppStore;
  const status = useAppSelector(s => s.auth.status);
  const userId = useAppSelector(s => s.auth.user?.id);
  useEffect(() => {
    if (status !== 'signedIn' || !userId) return;
    void startAccountSession(services, store);
    return () => services.sync.stop();
  }, [status, userId, services, store]);
  return null;
}

function ThemedStatusBar() {
  const { dark } = useTheme();
  // Edge-to-edge on both platforms: screens draw behind the bar and pad with safe-area insets.
  return <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />;
}
