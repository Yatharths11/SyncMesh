const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const WEBCRYPTO_SHIM = path.resolve(__dirname, 'src/polyfills/isomorphic-webcrypto.js');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = {
  resolver: {
    // See src/polyfills/isomorphic-webcrypto.js for why.
    resolveRequest: (context, moduleName, platform) => {
      if (moduleName === 'isomorphic-webcrypto/src/react-native') {
        return { type: 'sourceFile', filePath: WEBCRYPTO_SHIM };
      }
      return context.resolveRequest(context, moduleName, platform);
    },
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
