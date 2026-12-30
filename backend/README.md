# SyncMesh API

NestJS service for auth, documents, sharing and real-time CRDT sync.
See the [root README](../README.md) for the architecture and how sync works.

```bash
cp .env.example .env          # then set JWT_ACCESS_SECRET
npm install                   # npm 11+ (see root README)
npm run migration:run
npm run seed                  # optional demo users + documents
npm run start:dev
```

| Script | What it does |
| --- | --- |
| `npm run start:dev` | API on :3000 with reload |
| `npm test` | Unit tests (CRDT property tests, text diff, tokens) |
| `npm run test:e2e` | Boots **two** API instances against Postgres + Redis and tests auth, sync, offline merge, presence, roles, history |
| `npm run migration:run` / `migration:revert` | TypeORM migrations (hand-written SQL in `src/database/migrations`) |
| `npm run seed` | Demo data: `ada@syncmesh.dev` / `grace@syncmesh.dev` / `alan@syncmesh.dev`, password `syncmesh-demo-1` |
| `npm run smoke:cluster` | Convergence check against the 2-instance docker setup on :8080 |

## Module map

```
src/
  auth/        register/login/refresh/logout, device sessions, JWT guard, revocation cache
  users/       profile
  documents/   metadata CRUD, roles, list/search/recents, the access-control service
  sync/        Socket.io gateway, document registry, Postgres store, Redis bus, history
  sharing/     invite links + collaborator management
  common/      Redis clients, cluster events, rate-limit storage, error filter, health
  config/      validated environment
  database/    data source, migrations, seed
```

## HTTP API (prefix `/api`)

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/auth/register`, `/auth/login` | 5/min per IP, then 5 min block |
| POST | `/auth/refresh` | rotates the refresh token; replaying an old one revokes the session |
| POST | `/auth/logout` | |
| GET / DELETE | `/auth/sessions`, `/auth/sessions/:id` | list devices, sign one out; `DELETE /auth/sessions` signs out all others |
| GET / PATCH | `/users/me` | |
| GET / POST | `/documents` | `?q=&sort=updated\|recent&limit=&cursor=`; POST accepts a client-made `id` (idempotent) |
| GET / DELETE | `/documents/:id` | |
| POST | `/documents/:id/open` | records "recently opened" |
| GET | `/documents/:id/content` | current title + body |
| PUT | `/documents/:id/title` | applied as a CRDT edit |
| GET / POST | `/documents/:id/versions` | list / pin a named version |
| GET | `/documents/:id/versions/:vid` | |
| POST | `/documents/:id/versions/:vid/restore` | forward-only restore |
| GET / POST | `/documents/:id/members` | add by email |
| PATCH / DELETE | `/documents/:id/members/:userId` | change role / remove (or leave) |
| GET / POST / DELETE | `/documents/:id/share-links[/:linkId]` | invite links |
| POST | `/invites/preview`, `/invites/accept` | `{ token }` from a `syncmesh://invite/<token>` link |
| GET | `/health` | Postgres + Redis status, instance name |

Realtime protocol: [`src/sync/sync.protocol.ts`](src/sync/sync.protocol.ts).
