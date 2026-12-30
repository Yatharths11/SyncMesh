import 'reflect-metadata';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import { colorForUserId } from '../users/user-colors.js';
import dataSource from './data-source.js';

/**
 * Demo data for local development. Idempotent: re-running it skips users
 * that already exist. Document content is written as real Yjs updates, so
 * seeded documents go through exactly the same load path as user-made ones.
 *
 *   npm run seed
 */
const PASSWORD = 'syncmesh-demo-1';

const USERS = [
  { email: 'ada@syncmesh.dev', displayName: 'Ada Lovelace' },
  { email: 'grace@syncmesh.dev', displayName: 'Grace Hopper' },
  { email: 'alan@syncmesh.dev', displayName: 'Alan Turing' },
];

const DOCUMENTS = [
  {
    owner: 0,
    title: 'Offline-first: design notes',
    body: [
      'Every edit is applied locally first and stored on the device.',
      '',
      'The server is a peer with a durable log, not the arbiter of truth: Yjs merges concurrent edits deterministically, so there is nothing to "resolve" by hand.',
      '',
      'Open questions',
      '- How long do we keep the raw update log after compaction?',
      '- Should presence show selection ranges or just carets?',
    ].join('\n'),
    members: [
      { user: 1, role: 'editor' },
      { user: 2, role: 'viewer' },
    ],
  },
  {
    owner: 1,
    title: 'Team offsite agenda',
    body: 'Day 1\n09:00 Coffee\n09:30 Roadmap review\n\nDay 2\n10:00 Hack day kickoff',
    members: [{ user: 0, role: 'editor' }],
  },
  {
    owner: 0,
    title: 'Reading list',
    body: '- Designing Data-Intensive Applications\n- A comprehensive study of CRDTs (Shapiro et al.)\n- Local-first software (Ink & Switch)',
    members: [],
  },
] as const;

function yjsState(title: string, body: string): Buffer {
  const doc = new Y.Doc();
  doc.transact(() => {
    doc.getText('title').insert(0, title);
    doc.getText('body').insert(0, body);
  });
  return Buffer.from(Y.encodeStateAsUpdate(doc));
}

async function main(): Promise<void> {
  await dataSource.initialize();
  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });

  const userIds: string[] = [];
  for (const u of USERS) {
    const [existing] = (await dataSource.query(`SELECT id FROM users WHERE email = $1`, [u.email])) as Array<{ id: string }>;
    if (existing) {
      userIds.push(existing.id);
      continue;
    }
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO users (id, email, display_name, password_hash, avatar_color) VALUES ($1, $2, $3, $4, $5)`,
      [id, u.email, u.displayName, passwordHash, colorForUserId(id)],
    );
    userIds.push(id);
  }

  for (const d of DOCUMENTS) {
    const ownerId = userIds[d.owner];
    const [exists] = (await dataSource.query(`SELECT 1 FROM documents WHERE owner_id = $1 AND title = $2`, [
      ownerId,
      d.title,
    ])) as unknown[];
    if (exists) continue;

    await dataSource.transaction(async (tx) => {
      const id = randomUUID();
      const preview = d.body.replace(/\s+/g, ' ').trim().slice(0, 280);
      await tx.query(`INSERT INTO documents (id, owner_id, title, preview) VALUES ($1, $2, $3, $4)`, [id, ownerId, d.title, preview]);
      await tx.query(`INSERT INTO document_members (document_id, user_id, role, last_opened_at) VALUES ($1, $2, 'owner', now())`, [id, ownerId]);
      for (const m of d.members) {
        await tx.query(`INSERT INTO document_members (document_id, user_id, role) VALUES ($1, $2, $3)`, [id, userIds[m.user], m.role]);
      }
      await tx.query(`INSERT INTO document_updates (document_id, update, user_id) VALUES ($1, $2, $3)`, [id, yjsState(d.title, d.body), ownerId]);
    });
  }

  console.log(`Seeded. Sign in as any of: ${USERS.map((u) => u.email).join(', ')} / password: ${PASSWORD}`);
  await dataSource.destroy();
}

main().catch(async (err) => {
  console.error(err);
  await dataSource.destroy().catch(() => undefined);
  process.exit(1);
});
