/* global jest */
require('react-native-get-random-values');
jest.mock('@react-native-async-storage/async-storage', () => {
  const { MemoryStore } = require('./src/storage/kv');
  const store = new MemoryStore();
  return { __esModule: true, default: store, createAsyncStorage: () => store };
});

jest.mock('@react-native-community/netinfo', () =>
  require('@react-native-community/netinfo/jest/netinfo-mock.js'),
);

jest.mock('react-native-keychain', () => {
  let saved = false;
  return {
    ACCESSIBLE: { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AccessibleAfterFirstUnlockThisDeviceOnly' },
    setGenericPassword: jest.fn(async (username, password) => {
      saved = { username, password, service: 'syncmesh.refresh', storage: 'test' };
      return { service: 'syncmesh.refresh', storage: 'test' };
    }),
    getGenericPassword: jest.fn(async () => saved),
    resetGenericPassword: jest.fn(async () => {
      saved = false;
      return true;
    }),
  };
});

// A minimal stand-in for the bits of Reanimated the app uses (layout
// animations and shared transitions are visual only).
jest.mock('react-native-reanimated', () => {
  const { View, Text } = require('react-native');
  const animation = { duration: () => animation, delay: () => animation };
  const Animated = { View, Text };
  return { __esModule: true, default: Animated, ...Animated, FadeIn: animation, FadeOut: animation };
});

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
