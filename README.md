# SyncMesh

[![CI](https://github.com/Yatharths11/SyncMesh/actions/workflows/ci.yml/badge.svg)](https://github.com/Yatharths11/SyncMesh/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

An offline-first collaborative document editor: a React Native app and a NestJS
backend that keep documents in sync with **Yjs CRDTs** over **Socket.io**, scale
horizontally with **Redis pub/sub**, and persist every change to **Postgres**.

You can write with no connection. Your edits are saved on the phone, merged with
everyone else's when you reconnect, and the app always tells you which of your
edits have reached the server.

```
backend/            NestJS API + realtime sync server         -> backend/README.md
mobile/             React Native app (iOS + Android)          -> mobile/README.md
docker-compose.yml  Postgres + Redis (+ optional 2-instance cluster behind nginx)
infra/nginx.conf    WebSocket-aware load balancer for the cluster profile
```

---

## Architecture

```
   ┌──────────── phone ────────────┐                 ┌──────── backend (N instances) ────────┐
   │ Editor (TextInput <-> Y.Text) │                 │                                       │
   │        │ local transaction    │   Socket.io     │ SyncGateway  (auth, roles, routing)   │
   │        ▼                      │   /sync ns      │      ▼                                │
   │ DocumentSync ── Outbox ───────┼──── doc:update ─┼─▶ DocumentRegistry                    │
   │   │   (unacked edits)         │◀─── ack ────────┼──   1. append update (Postgres)       │
   │   ▼                           │                 │     2. apply to in-memory Y.Doc       │
   │ LocalDocumentStore            │◀─── doc:update ─┼──   3. fan out: room + Redis ─────┐   │
   │   (AsyncStorage: state+outbox)│                 │                                   │   │
   │                               │                 │ Postgres: snapshots + update log  │   │
   │ Redux: auth, documents,       │   REST /api     │ Redis:  pub/sub, rate limits,     │   │
   │        sync status, settings  │◀───────────────▶│         revoked-session deny-list │   │
   └───────────────────────────────┘                 └───────────────────────────────────┼───┘
                                                  other instances ◀── syncmesh:doc:<id> ─┘
```

**Backend** (`backend/src`). One NestJS module per concern:

| Module | Responsibility |
| --- | --- |
| `auth` | Register/login (argon2id), 15-minute JWT access tokens, opaque rotating refresh tokens with reuse detection, per-device sessions that can be listed and revoked |
| `users` | Profile, avatar colour |
| `documents` | Metadata CRUD with client-generated UUIDs (idempotent create), roles (owner/editor/viewer), keyset-paginated list, trigram title search, recents |
| `sync` | Yjs documents: Socket.io gateway, in-memory registry, Postgres store (snapshots + update log), Redis bus, version history and restore |
| `sharing` | Members by email, invite links (`syncmesh://invite/<token>`, hashed at rest, expiry and use limits) |
| `common` | Redis, cluster events, error envelope, health, Redis-backed rate-limit storage |

Validation is `class-validator` on every DTO with unknown fields rejected. Credential
endpoints are limited to 5 attempts per minute per IP with a 5-minute block, counted in
Redis so the limit holds across instances. Logs are structured JSON (pino) with request
ids. The schema is defined by hand-written SQL migrations (TypeORM), and there's a seed
script.

**Mobile** (`mobile/src`). The sync engine in `src/sync` is plain TypeScript with no
React. The UI reads its state through Redux. The objects that must not live in Redux
(sockets, Y.Docs, credentials) are built once in `app/bootstrap.ts` and reach thunks
through the thunk `extra` argument.

---

## How sync and conflict resolution work

### The document is a CRDT

Each document is a `Y.Doc` with two `Y.Text`s, `title` and `body`
(`documentSchema.ts`, the same on both sides). Yjs gives every inserted character a
unique id (client id + clock) and a position *relative to its neighbours*, not an
index. Any two replicas that have seen the same set of updates hold the same text,
whatever order the updates arrived in. That is what makes offline editing safe:

* **Concurrent inserts** at different places both survive, untouched.
* **Concurrent inserts at the same place** are ordered deterministically (by client
  id), identically on every device. Nobody's text is dropped.
* **Delete vs. edit**: deleting a sentence while someone else edits inside it removes
  the characters that existed when you deleted them; their newly typed characters
  survive.
* **Title renames** are CRDT edits too, so two people renaming offline merge rather
  than one overwriting the other.

This is not last-write-wins anywhere: there is no timestamp comparison and no
"server copy wins". The server is a peer that stores and relays updates. It never
picks between versions.

### Keeping edits small

A `TextInput` reports whole strings. Writing the whole string into the Y.Text would
delete and re-insert every character and clobber anyone typing concurrently.
`computeSplice` turns each change into the smallest single splice (common prefix and
suffix). It uses the caret position to place an edit correctly inside runs of
identical characters (typing `a` at the start of `aa`), and never splits an emoji's
surrogate pair. Remote changes move the local caret through the Yjs delta
(`transformIndex`), so text arriving above you doesn't push your cursor around.

### The handshake (reconnect after any amount of time offline)

```
client                                       server
  | doc:join {stateVector: what I have}  ->  |
  | <- {update: what you lack, stateVector}  |   sync step 1
  | doc:update {update: what you lack}   ->  |   sync step 2 (all offline edits)
  | <- ack {stateVector}                     |
```

A state vector is a compact summary of what a replica has seen ("client 7 up to clock
42"). Each side sends exactly what the other is missing, so the handshake is correct
whether you were offline for a second or a month, and whatever the other side did
meanwhile.

### "Are my edits safe?": the outbox

The client cannot use state vectors to decide whether it's in sync, because Yjs
deletions don't advance the state vector. You can delete a paragraph and still have
a state vector identical to the server's. Instead, every local transaction goes into
an **Outbox** and leaves it only when the server acknowledges the update that carried
it. The server acks only **after the update is committed to Postgres**. So:

* `pendingEdits === 0` and joined means every edit is on the server: **Synced**.
* Pending edits with no connection: **Offline · N queued**. These edits are on the
  device, in the same atomic write as the document state.
* After a reconnect in which the server had changes you lacked *and* you had offline
  edits: **Conflict resolved** for a few seconds. The CRDT merged both sides, and
  the detail sheet says so in plain words.

The step-2 diff is computed in the same synchronous block that records which outbox
entries it covers. Edits typed during the handshake are sent separately, and a lost
ack just leaves entries pending until the next handshake resends them. Yjs ignores
duplicates, so nothing is applied twice.

### Durability on the phone

`LocalDocumentStore` is a y-indexeddb equivalent on AsyncStorage (SQLite-backed). It
writes the full document state and the outbox in **one** `setMany`, debounced 250 ms
with a 1 s maximum, and flushes immediately when the app is backgrounded. A
`sync:pending` index lets the app find documents with unsent edits at launch, and
`DocumentManager.drainPending` syncs them in the background as soon as a connection
returns, even documents you never reopen. Documents created offline get their UUID
on the device and are registered with an idempotent `POST /documents {id}` before
their first join.

### Server write path and horizontal scaling

For each `doc:update` the server:

1. checks the socket's role (viewers can't write),
2. appends the update to `document_updates` under a **shared** advisory lock and
   waits for COMMIT,
3. applies it to the in-memory Y.Doc,
4. broadcasts it to the room on this instance **and** on Redis channel
   `syncmesh:doc:<id>`, where every other instance holding that document applies it and
   forwards it to its own sockets,
5. acks with the new state vector.

When loading a document, an instance subscribes to its Redis channel **before**
reading Postgres, so an update published between the read and the subscribe can't be
lost. Every N updates the log is folded into a snapshot (`Y.mergeUpdates`) under an
**exclusive** advisory lock, so compaction never races an append. Snapshots double as
**version history**. Restoring a version is forward-only: the server computes the edit
from today's text to the old text and applies it as a new change. History is never
rewritten, live collaborators merge with it, and the pre-restore state is pinned first
so a restore can itself be undone.

Presence (who's here, cursors as Yjs relative positions) uses `y-protocols/awareness`,
is relayed the same way, and is cleared when a socket disconnects.

### Sessions and revocation

Refresh tokens are `<sessionId>.<secret>`, stored as SHA-256 and rotated with a
compare-and-set UPDATE on every use. Presenting an already-rotated token is treated as
theft and revokes the session. The app therefore refreshes **single-flight** and writes
the new token to the Keychain before using it. Revoking a session (from Settings →
Devices on another phone) adds it to a Redis deny-list that access tokens are checked
against, and publishes a cluster event that disconnects that device's sockets on every
instance at once. Being offline never signs you out. Only a definite 401 from the
refresh endpoint does.

---

## Running it locally

Prerequisites: Node 22.11+, **npm 11+** (`npx npm@11 install` works if your npm is
older), Docker, and Xcode and/or Android Studio for the app.

```bash
# 1. Postgres + Redis
docker compose up -d

# 2. API
cd backend
cp .env.example .env            # set JWT_ACCESS_SECRET (command in the file)
npm install
npm run migration:run
npm run seed                    # ada@syncmesh.dev / grace@… / alan@…, password syncmesh-demo-1
npm run start:dev               # http://localhost:3000, health at /health

# 3. App
cd ../mobile
npm install
npm run bootstrap:native        # generates ios/ and android/, registers syncmesh://
(cd ios && bundle install && bundle exec pod install)
npm run ios                     # or: npm run android
```

If the API logs `password authentication failed for user "syncmesh"`, it reached a
Postgres other than the one in docker-compose (which publishes on host port **5433**,
user/password/db all `syncmesh`). Check, then fix:

```bash
grep DATABASE_URL backend/.env     # must say localhost:5433
lsof -nP -iTCP:5433 -sTCP:LISTEN   # should be Docker (com.docker / vpnkit)
docker compose down -v && docker compose up -d   # recreate the DB if an old volume has another password
```

To see horizontal scaling, run two API instances behind nginx:

```bash
docker compose --profile scale up -d --build   # api-1 + api-2 behind :8080
cd backend && npm run smoke:cluster            # 4 clients across both instances converge
```

Point the app at `:8080` with `API_URL_OVERRIDE` in `mobile/src/config.ts`.

---

## How offline sync was tested

Correct sync is the point of this project, so it's tested at three levels, and each
level runs real Yjs, never a mock of it.

**1. Backend unit tests** (`cd backend && npm test`, 36 tests). Randomised convergence
tests: several replicas make random concurrent inserts and deletes, exchange updates in
shuffled orders with duplicates, and must end byte-identical. Also covered: the text
splice (including emoji), snapshot compaction equivalence, and refresh-token
parsing.

**2. Backend end-to-end** (`npm run test:e2e`, 13 tests). Boots **two API
instances** against real Postgres and Redis, with headless clients that speak the app's
protocol, connected to *different* instances:
* live convergence across instances (Redis fan-out),
* two clients edit while disconnected, reconnect, and converge with both edits kept,
* durability: write, evict, load the document on a *fresh* instance, content intact,
* presence relay and clean-up on disconnect,
* role enforcement (viewers can't write), and live removal of a member's socket,
* compaction, named versions, and forward-only restore,
* refresh rotation, reuse detection revoking the session, and socket kick on revoke,
* rate limiting (429), pagination, idempotent create.

**3. The app's own engine** (`cd mobile`):
* `npm test` (35 tests): `DocumentSync` against an in-memory server with the
  backend's semantics. Covers merging edits from two offline devices, an offline
  *deletion* (which a state-vector check would miss), unsent edits surviving an app
  relaunch, a lost ack resent without duplicating text, edits typed during the
  handshake, and a viewer's local edits flagged as unsaveable. Also the outbox,
  caret mapping, the status indicator's states, single-flight token refresh, deep-link
  parsing, and a full-app render test (sign up, empty list, create a document).
* `npm run test:integration`: the **real** `SyncClient` + `DocumentSync` + `AuthSession`
  against a running backend, with the two "phones" on two different instances.
  Alice creates a document before ever connecting. Bob goes offline, the app is
  relaunched, both keep editing, and on reconnect both devices and the server's
  `GET /content` converge on the merged text, with Bob's status recording the merge.
  A second test revokes a session from another device and checks the socket is
  dropped at once.
* `npm run smoke:cluster` (backend): 4 socket clients spread over the docker cluster
  converge on the same 80 characters.

**By hand on simulators**, the checks to repeat after a change:

1. Open the same document on two simulators. Typing on one appears on the other with
   a tinted caret and a name in the presence row.
2. Turn networking off for one simulator (macOS: Network Link Conditioner, "100%
   Loss"; Android emulator: `adb shell svc wifi disable && adb shell svc data disable`).
   The pill changes to **Offline · N queued** and the list shows "N unsynced edits".
   Keep typing; nothing blocks.
3. Edit the same paragraph on the online device.
4. Kill and relaunch the offline app. The text and the queued count are still there.
5. Reconnect. The pill goes **Connecting… → Syncing… → Conflict resolved → Synced**,
   both devices show the same merged text, and the version history on the server
   includes it.

What was **not** done in this environment: the app was not run on an iOS simulator or
Android emulator (the cloud machine that built it has neither). Everything above the
native layer runs in the tests, but treat the first device run as the real UI check.

---

## Design notes and trade-offs

* **Websocket only, no long-polling.** Polling would need sticky sessions at the load
  balancer. All shared state is in Postgres and Redis, so any instance can serve any
  socket.
* **Durable ack, not optimistic ack.** The server acks after COMMIT, so "Synced" is a
  promise about the database, not about a server's memory.
* **Lost refresh responses.** If a refresh response is lost in transit, the phone
  still holds the old token, and its next refresh looks like reuse, so the session is
  revoked and the user signs in again. That is the safe failure; a grace window would
  weaken theft detection.
* **Remote carets** are drawn by a non-interactive `Text` laid out behind the
  `TextInput` with identical metrics. That leaves typing (IME, autocorrect) undisturbed.
  The cost is that alignment depends on both views using the same font metrics, which
  the shared style enforces.
* **Deleting a document needs a connection.** Unlike edits, deletion affects every
  collaborator, so it isn't queued offline.
