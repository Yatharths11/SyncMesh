// Smoke test for the scaled deployment (docker compose --profile scale up).
// Connects several clients through the round-robin gateway, so they land on
// different API instances, and checks every replica converges.
//
//   node scripts/cluster-smoke.mjs [http://localhost:8080]
import { io } from 'socket.io-client';
import * as Y from 'yjs';

const BASE = process.argv[2] ?? 'http://localhost:8080';
const CLIENTS = 4;

async function api(method, path, token, body) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

const stamp = Date.now();
const users = [];
for (let i = 0; i < CLIENTS; i++) {
  const r = await api('POST', '/auth/register', null, {
    email: `smoke-${stamp}-${i}@syncmesh.dev`, password: 'password123', displayName: `Smoke ${i}`,
  });
  users.push(r.tokens.accessToken);
}
const doc = await api('POST', '/documents', users[0], { title: 'Cluster smoke' });
const link = await api('POST', `/documents/${doc.id}/share-links`, users[0], { role: 'editor' });
for (const token of users.slice(1)) await api('POST', '/invites/accept', token, { token: link.token });

const replicas = await Promise.all(users.map(async (token, i) => {
  const ydoc = new Y.Doc();
  const socket = io(`${BASE}/sync`, { auth: { token }, transports: ['websocket'] });
  await new Promise((ok, fail) => { socket.once('connect', ok); socket.once('connect_error', fail); });
  socket.on('doc:update', ({ update }) => Y.applyUpdate(ydoc, new Uint8Array(update), 'remote'));
  const ack = await socket.emitWithAck('doc:join', { documentId: doc.id, stateVector: Y.encodeStateVector(ydoc) });
  Y.applyUpdate(ydoc, new Uint8Array(ack.update), 'remote');
  ydoc.on('update', (update, origin) => {
    if (origin !== 'remote') socket.emitWithAck('doc:update', { documentId: doc.id, update });
  });
  return { i, ydoc, socket };
}));

// Everyone types at once.
for (let round = 0; round < 20; round++) {
  for (const r of replicas) r.ydoc.getText('body').insert(0, `${r.i}`);
}

const deadline = Date.now() + 5000;
let texts;
do {
  await new Promise((r) => setTimeout(r, 100));
  texts = replicas.map((r) => r.ydoc.getText('body').toString());
} while (new Set(texts).size > 1 && Date.now() < deadline);

replicas.forEach((r) => r.socket.disconnect());
if (new Set(texts).size !== 1 || texts[0].length !== CLIENTS * 20) {
  console.error('DIVERGED', texts);
  process.exit(1);
}
console.log(`OK: ${CLIENTS} clients via ${BASE} converged on ${texts[0].length} chars`);
