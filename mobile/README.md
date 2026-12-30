# SyncMesh mobile

React Native 0.88 (TypeScript, New Architecture), Redux Toolkit, React Navigation,
Reanimated 4, Yjs. See the [root README](../README.md) for the architecture and how
sync works.

## First run

`ios/` and `android/` are **not** in the repository. Generate them once before the
first `npm run ios` / `npm run android` (both refuse to start, with these instructions,
until you do):

```bash
npm install                      # npm 11+
npm run bootstrap:native         # generates ios/ and android/ with the official RN CLI
(cd ios && bundle install && bundle exec pod install)   # macOS, for iOS
npm start                        # Metro, in its own terminal
npm run ios                      # or: npm run android
```

`bootstrap:native` exists because the native projects contain generated binaries
(Gradle wrapper, Xcode project). The script runs `@react-native-community/cli init`
for React Native 0.88.1 and copies `ios/` and `android/` in, then registers the
`syncmesh://` URL scheme on both platforms. All app code is in `src/`.

The app talks to `http://localhost:3000` on the iOS simulator and
`http://10.0.2.2:3000` on the Android emulator. For a physical phone, set
`API_URL_OVERRIDE` in `src/config.ts` to your computer's LAN address.

## Scripts

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests: outbox, sync engine against an in-memory server, text diffing, caret mapping, status indicator, auth refresh, deep links, and a full-app smoke test |
| `npm run test:integration` | The app's real sync engine against a running backend (see below) |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |

```bash
# Integration: two "phones" on two backend instances.
SYNCMESH_API_URL=http://localhost:3000 SYNCMESH_API_URL_2=http://localhost:3001 npm run test:integration
```

## Source map

```
src/
  App.tsx                 providers + session lifecycle
  app/                    bootstrap (object graph), runtime (NetInfo, AppState, cache)
  api/                    fetch wrapper, typed endpoints, wire types
  auth/                   AuthSession (single-flight token refresh), Keychain storage
  sync/                   the sync engine, no React in here
    DocumentSync.ts         one Y.Doc kept in sync with disk and server
    Outbox.ts               unacknowledged local edits (what "safe" means)
    LocalDocumentStore.ts   AsyncStorage persistence (the y-indexeddb equivalent)
    SyncClient.ts           the shared Socket.io connection
    DocumentManager.ts      ref-counted sessions + background drain of queued edits
    DocumentRegistrar.ts    documents created offline, registered on reconnect
    syncIndicator.ts        state -> "Synced / Syncing / Offline / Conflict resolved"
  editor/                 TextInput <-> Y.Text binding, presence overlay, status pill
  store/                  Redux slices: auth, documents, sync, settings
  screens/                auth, documents, share, sessions, settings, invite, versions
  navigation/             stack, deep-link parsing
  theme/                  tokens (light/dark), ThemeProvider
```

## Deep links

| Link | Opens |
| --- | --- |
| `syncmesh://invite/<token>` | Invite preview, then the document after you accept |
| `syncmesh://doc/<uuid>` | That document, if you have access |

A link opened while signed out is kept in the store and followed right after sign-in.

```bash
xcrun simctl openurl booted "syncmesh://invite/<token>"
adb shell am start -W -a android.intent.action.VIEW -d "syncmesh://invite/<token>"
```
