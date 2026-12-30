/**
 * Two projects:
 *  - unit: fast, no network. `npm test`.
 *  - integration: drives the app's real sync engine against a running
 *    backend. Skipped unless SYNCMESH_API_URL is set (see README).
 */
module.exports = {
  projects: [
    {
      displayName: 'unit',
      preset: '@react-native/jest-preset',
      setupFiles: ['<rootDir>/jest.setup.js'],
      testMatch: ['<rootDir>/__tests__/**/*.test.ts?(x)'],
      testPathIgnorePatterns: ['/node_modules/', '<rootDir>/__tests__/integration/'],
      moduleNameMapper: {
        '^isomorphic-webcrypto/src/react-native$': '<rootDir>/src/polyfills/isomorphic-webcrypto.js',
      },
      transformIgnorePatterns: [
        'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation|react-native-.*|@reduxjs|immer|redux|react-redux)/)',
      ],
    },
    {
      displayName: 'integration',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/__tests__/integration/**/*.test.ts'],
    },
  ],
};
