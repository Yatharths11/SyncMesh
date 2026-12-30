#!/usr/bin/env node
/**
 * Runs before `npm run ios` / `npm run android`. The native projects are
 * generated (see bootstrap-native.sh), so on a fresh checkout they don't
 * exist yet and the React Native CLI fails with an unhelpful
 * "Cannot read properties of null". This says what to run instead.
 */
const fs = require('fs');
const path = require('path');

const platform = process.argv[2];
const root = path.resolve(__dirname, '..');
const exists = p => fs.existsSync(path.join(root, p));

function fail(lines) {
  console.error(['', ...lines, ''].join('\n'));
  process.exit(1);
}

if (!exists('node_modules')) {
  fail(['node_modules/ is missing. From mobile/, run:', '', '  npm install']);
}

if (!exists(platform)) {
  fail([
    `${platform}/ has not been generated yet. From mobile/, run:`,
    '',
    '  npm run bootstrap:native',
    ...(platform === 'ios'
      ? ['  cd ios && bundle install && bundle exec pod install && cd ..', '  npm run ios']
      : ['  npm run android']),
  ]);
}

if (platform === 'ios' && !exists('ios/Pods')) {
  fail([
    'CocoaPods dependencies are not installed. From mobile/, run:',
    '',
    '  cd ios && bundle install && bundle exec pod install && cd ..',
    '  npm run ios',
  ]);
}
