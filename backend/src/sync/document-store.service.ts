import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import * as Y from 'yjs';
import { DocumentSnapshot, type SnapshotKind } from './entities/document-snapshot.entity.js';
import { DocumentUpdate } from './entities/document-update.entity.js';

/** Per-document advisory lock id, derived from the document uuid ($1). */
const LOCK_KEY = `hashtextextended('syncmesh:doc:' || $1::text, 0)`;

export interface LoadedState {
  /** Single merged Yjs update representing the whole document. */
  state: Uint8Array;
  /** Updates stored after the newest snapshot; drives compaction. */
  tailLength: number;
}

/**
 * Durable storage for CRDT state: an append-only update log plus snapshots.
 *
 * ## Why the advisory locks
 * `bigserial` ids are handed out at INSERT time, not COMMIT time. Without
 * coordination a compaction could read max(id) = 10 while update 9 is still
 * uncommitted, write a snapshot "upto 10", and update 9 would then be skipped
 * by every future load. So:
 *   - every append holds a *shared* per-document advisory lock, and
 *   - compaction takes the *exclusive* one,
 * meaning compaction only ever runs when no append is in flight for that
 * document. Appends never block each other.
 */
@Injectable()
export class DocumentStore {
  private readonly logger = new Logger(DocumentStore.name);

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  /** Durably appends an update. Resolves only after COMMIT. */
  async append(documentId: string, update: Uint8Array, userId: string | null): Promise<string> {
    return this.db.transaction(async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock_shared(${LOCK_KEY})`, [documentId]);
      const [row] = (await tx.query(
        `INSERT INTO document_updates (document_id, update, user_id) VALUES ($1, $2, $3) RETURNING id`,
        [documentId, Buffer.from(update), userId],
      )) as Array<{ id: string }>;
      return row.id;
    });
  }

  async load(documentId: string): Promise<LoadedState> {
    return this.readState(this.db.manager, documentId);
  }

  /**
   * Folds the update tail into a new snapshot. Returns null when there was
   * nothing new to fold (for automatic compaction).
   */
  async snapshot(
    documentId: string,
    opts: { kind: SnapshotKind; label?: string | null; createdBy?: string | null; force?: boolean },
  ): Promise<DocumentSnapshot | null> {
    return this.db.transaction(async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(${LOCK_KEY})`, [documentId]);

      const { state, tailLength, maxUpdateId } = await this.readState(tx, documentId);
      if (tailLength === 0 && !opts.force) return null;

      const [row] = (await tx.query(
        `INSERT INTO document_snapshots (document_id, state, upto_update_id, kind, label, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, document_id AS "documentId", upto_update_id AS "uptoUpdateId", kind, label,
                   created_by AS "createdBy", created_at AS "createdAt"`,
        [documentId, Buffer.from(state), maxUpdateId, opts.kind, opts.label ?? null, opts.createdBy ?? null],
      )) as DocumentSnapshot[];
      this.logger.debug({ documentId, folded: tailLength, kind: opts.kind }, 'Snapshot written');
      return row;
    });
  }

  listSnapshots(documentId: string, limit = 50): Promise<DocumentSnapshot[]> {
    return this.db.getRepository(DocumentSnapshot).find({
      where: { documentId },
      order: { id: 'DESC' },
      take: limit,
    });
  }

  async getSnapshotState(documentId: string, snapshotId: string): Promise<{ snapshot: DocumentSnapshot; state: Uint8Array }> {
    const snapshot = await this.db
      .getRepository(DocumentSnapshot)
      .createQueryBuilder('s')
      .addSelect('s.state')
      .where('s.id = :snapshotId AND s.document_id = :documentId', { snapshotId, documentId })
      .getOne();
    if (!snapshot) throw new NotFoundException('Version not found');
    return { snapshot, state: new Uint8Array(snapshot.state) };
  }

  private async readState(
    em: EntityManager,
    documentId: string,
  ): Promise<LoadedState & { maxUpdateId: string }> {
    const [snap] = (await em.query(
      `SELECT state, upto_update_id FROM document_snapshots
       WHERE document_id = $1 ORDER BY upto_update_id DESC, id DESC LIMIT 1`,
      [documentId],
    )) as Array<{ state: Buffer; upto_update_id: string }>;

    const after = snap?.upto_update_id ?? '0';
    const tail = (await em.query(
      `SELECT id, update FROM document_updates WHERE document_id = $1 AND id > $2 ORDER BY id`,
      [documentId, after],
    )) as Array<Pick<DocumentUpdate, 'id' | 'update'>>;

    const parts: Uint8Array[] = [];
    if (snap) parts.push(new Uint8Array(snap.state));
    for (const u of tail) parts.push(new Uint8Array(u.update));

    // mergeUpdates works on the binary encoding without instantiating a Y.Doc.
    const state = parts.length === 0 ? emptyState() : parts.length === 1 ? parts[0] : Y.mergeUpdates(parts);
    return { state, tailLength: tail.length, maxUpdateId: tail.at(-1)?.id ?? after };
  }
}

let cachedEmpty: Uint8Array | null = null;
function emptyState(): Uint8Array {
  cachedEmpty ??= Y.encodeStateAsUpdate(new Y.Doc());
  return cachedEmpty;
}
