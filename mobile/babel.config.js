module.exports = {
  presets: ['module:@react-native/babel-preset'],
  // Reanimated 4 worklets. Must be the last plugin.
  plugins: ['react-native-worklets/plugin'],
};
