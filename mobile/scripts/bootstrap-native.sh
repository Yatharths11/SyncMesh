#!/usr/bin/env bash
#
# Generates the native iOS and Android projects for SyncMesh with the official
# React Native CLI, then registers the `syncmesh://` deep-link scheme.
#
# The native folders are generated rather than hand-written so they match
# React Native 0.88.1 exactly (Gradle wrapper, Xcode project, Podfile).
# Everything app-specific lives in JavaScript under src/.
#
# Usage:  npm run bootstrap:native            (from mobile/)
#         npm run bootstrap:native -- --force (regenerate, replacing ios/ and android/)
set -euo pipefail

RN_VERSION="0.88.1"
CLI_VERSION="21.1.1"
APP_NAME="SyncMesh"
SCHEME="syncmesh"

cd "$(dirname "$0")/.."
ROOT="$(pwd)"

if [[ -d ios || -d android ]]; then
  if [[ "${1:-}" != "--force" ]]; then
    echo "ios/ or android/ already exists. Re-run with --force to regenerate them." >&2
    exit 1
  fi
  rm -rf ios android
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "› Generating native projects with React Native ${RN_VERSION}…"
(
  cd "$TMP"
  npx --yes "@react-native-community/cli@${CLI_VERSION}" init "$APP_NAME" \
    --version "$RN_VERSION" --skip-install --skip-git-init --install-pods false
)
cp -R "$TMP/$APP_NAME/ios" "$TMP/$APP_NAME/android" "$ROOT/"

echo "› Registering the ${SCHEME}:// deep link on Android…"
MANIFEST="android/app/src/main/AndroidManifest.xml"
if ! grep -q "android:scheme=\"${SCHEME}\"" "$MANIFEST"; then
  perl -0pi -e 's#(<category android:name="android.intent.category.LAUNCHER" />\s*</intent-filter>)#$1
        <intent-filter>
            <action android:name="android.intent.action.VIEW" />
            <category android:name="android.intent.category.DEFAULT" />
            <category android:name="android.intent.category.BROWSABLE" />
            <data android:scheme="'"${SCHEME}"'" />
        </intent-filter>#' "$MANIFEST"
fi
grep -q "android:scheme=\"${SCHEME}\"" "$MANIFEST" || { echo "Failed to patch $MANIFEST" >&2; exit 1; }

PLIST="ios/${APP_NAME}/Info.plist"
if [[ -x /usr/libexec/PlistBuddy ]]; then
  echo "› Registering the ${SCHEME}:// deep link on iOS…"
  if ! /usr/libexec/PlistBuddy -c "Print :CFBundleURLTypes" "$PLIST" >/dev/null 2>&1; then
    /usr/libexec/PlistBuddy \
      -c "Add :CFBundleURLTypes array" \
      -c "Add :CFBundleURLTypes:0 dict" \
      -c "Add :CFBundleURLTypes:0:CFBundleURLName string com.syncmesh.app" \
      -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" \
      -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string ${SCHEME}" \
      "$PLIST"
  fi
else
  echo "! PlistBuddy not found (not macOS): add the ${SCHEME} URL scheme to ${PLIST} by hand if you build for iOS." >&2
fi

cat <<EOF

Done. Next:
  npm install
  (cd ios && bundle install && bundle exec pod install)   # iOS only, on macOS
  npm run ios        # or: npm run android

Test a share link on a simulator:
  xcrun simctl openurl booted "${SCHEME}://invite/<token>"
  adb shell am start -W -a android.intent.action.VIEW -d "${SCHEME}://invite/<token>"
EOF
