module.exports = {
  root: true,
  extends: '@react-native',
  ignorePatterns: ['ios/', 'android/', 'coverage/'],
  rules: {
    // `void promise` marks a deliberately un-awaited promise; we use it on purpose.
    'no-void': 'off',
    // Theme-dependent styles are composed inline from tokens.
    'react-native/no-inline-styles': 'off',
    // Navigation header render props (headerRight: () => ...) are the documented API.
    'react/no-unstable-nested-components': ['warn', { allowAsProps: true }],
  },
};
