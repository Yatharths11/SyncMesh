/* global globalThis */
/**
 * lib0 (Yjs's utility library) resolves `lib0/webcrypto` to
 * `isomorphic-webcrypto/src/react-native` under React Native. That package is
 * large and unmaintained, and Yjs only needs getRandomValues (for client ids),
 * which react-native-get-random-values already installs on globalThis.crypto.
 * metro.config.js and jest.config.js point the import here instead.
 */
const webcrypto = {
  ensureSecure() {},
  get subtle() {
    return globalThis.crypto && globalThis.crypto.subtle;
  },
  getRandomValues(array) {
    if (!globalThis.crypto || !globalThis.crypto.getRandomValues) {
      throw new Error('crypto.getRandomValues missing: import react-native-get-random-values first');
    }
    return globalThis.crypto.getRandomValues(array);
  },
};

module.exports = webcrypto;
module.exports.default = webcrypto;
