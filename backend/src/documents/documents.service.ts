import { ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import { ClusterEventsService } from '../common/cluster/cluster-events.service.js';
import type { PublicUser } from '../users/dto/user.response.js';
import { DocumentAccessService } from './document-access.service.js';
import type { DocumentRole } from './document-role.js';
import type { CreateDocumentDto } from './dto/create-document.dto.js';
import type { DocumentPage, DocumentSummary } from './dto/document.response.js';
import type { ListDocumentsQuery } from './dto/list-documents.query.js';
import { DocumentMember } from './entities/document-member.entity.js';
import { Document } from './entities/document.entity.js';

/** How many member avatars the list shows before "+N". */
const AVATAR_STACK = 4;

interface SummaryRow {
  id: string;
  title: string;
  preview: string;
  role: DocumentRole;
  created_at: Date;
  content_updated_at: Date;
  last_opened_at: Date | null;
  owner: PublicUser;
  members: Array<PublicUser & { role: DocumentRole }>;
  member_count: number;
  /** Full-precision (microsecond) timestamp text for the keyset cursor. */
  cursor_ts: string;
}

@Injectable()
export class DocumentsService {
  constructor(
    @InjectRepository(Document) private readonly documents: Repository<Document>,
    @InjectDataSource() private readonly db: DataSource,
    private readonly access: DocumentAccessService,
    private readonly cluster: ClusterEventsService,
  ) {}

  /**
   * Creates a document owned by `userId`. Idempotent for the owner when the
   * client supplies an id, because an offline client may retry this call
   * after a flaky reconnect without knowing whether the first attempt landed.
   */
  async create(userId: string, dto: CreateDocumentDto): Promise<{ created: boolean; document: DocumentSummary }> {
    const id = dto.id ?? randomUUID();

    const created = await this.db.transaction(async (tx) => {
      const inserted = await tx
        .createQueryBuilder()
        .insert()
        .into(Document)
        .values({ id, ownerId: userId, title: dto.title ?? '' })
        .orIgnore() // ON CONFLICT DO NOTHING
        .returning(['id'])
        .execute();
      if (inserted.raw.length === 0) return false;
      await tx.insert(DocumentMember, { documentId: id, userId, role: 'owner', lastOpenedAt: new Date() });
      return true;
    });

    if (!created) {
      const existing = await this.documents.findOne({ where: { id }, withDeleted: true });
      if (!existing || existing.ownerId !== userId || existing.deletedAt) {
        throw new ConflictException('A document with this id already exists');
      }
    }
    return { created, document: await this.getSummary(userId, id) };
  }

  async list(userId: string, query: ListDocumentsQuery): Promise<DocumentPage> {
    const params: unknown[] = [userId];
    const where: string[] = ['d.deleted_at IS NULL'];

    if (query.q) {
      params.push(`%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      where.push(`d.title ILIKE $${params.length}`);
    }

    let order: string;
    if (query.sort === 'recent') {
      where.push('me.last_opened_at IS NOT NULL');
      order = 'me.last_opened_at DESC, d.id DESC';
    } else {
      // Keyset pagination: stable under concurrent inserts, O(limit) per page.
      const cursor = query.cursor ? decodeCursor(query.cursor) : null;
      if (cursor) {
        params.push(cursor.updatedAt, cursor.id);
        where.push(`(d.content_updated_at, d.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
      }
      order = 'd.content_updated_at DESC, d.id DESC';
    }
    params.push(query.limit + 1);

    const rows = await this.summaries(`${where.join(' AND ')}`, order, `$${params.length}`, params);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    // The cursor keeps Postgres' microsecond precision: an ISO string (ms)
    // would make rows that differ only in microseconds fall between pages.
    const hasMore = rows.length > query.limit && last && query.sort === 'updated';
    return {
      items: page.map(toSummary),
      nextCursor: hasMore ? encodeCursor(last.cursor_ts, last.id) : null,
    };
  }

  async getSummary(userId: string, documentId: string): Promise<DocumentSummary> {
    await this.access.assert(documentId, userId, 'read');
    const [row] = await this.summaries('d.id = $2 AND d.deleted_at IS NULL', 'd.id', '1', [userId, documentId]);
    return toSummary(row);
  }

  async markOpened(userId: string, documentId: string): Promise<void> {
    await this.access.assert(documentId, userId, 'read');
    await this.db.getRepository(DocumentMember).update({ documentId, userId }, { lastOpenedAt: new Date() });
  }

  async softDelete(userId: string, documentId: string): Promise<void> {
    await this.access.assert(documentId, userId, 'delete');
    await this.documents.softDelete({ id: documentId });
    await this.cluster.publish({ type: 'document.deleted', documentId });
  }

  /** Called by the sync layer after content changes; keeps list/search data fresh. */
  async updateDerivedMetadata(documentId: string, meta: { title: string; preview: string }): Promise<void> {
    await this.documents.update(
      { id: documentId },
      { title: meta.title.slice(0, 200), preview: meta.preview.slice(0, 280), contentUpdatedAt: new Date() },
    );
  }

  /**
   * One round trip for a page of list rows, including the owner and an
   * avatar stack, instead of N+1 queries per document.
   */
  private summaries(where: string, order: string, limit: string, params: unknown[]): Promise<SummaryRow[]> {
    return this.db.query(
      `
      SELECT d.id, d.title, d.preview, d.created_at, d.content_updated_at,
             d.content_updated_at::text AS cursor_ts,
             me.role, me.last_opened_at,
             json_build_object('id', o.id, 'displayName', o.display_name, 'avatarColor', o.avatar_color) AS owner,
             (SELECT count(*)::int FROM document_members WHERE document_id = d.id) AS member_count,
             COALESCE((
               SELECT json_agg(json_build_object(
                        'id', u.id, 'displayName', u.display_name,
                        'avatarColor', u.avatar_color, 'role', m.role)
                      ORDER BY (m.role = 'owner') DESC, m.created_at)
               FROM (SELECT * FROM document_members WHERE document_id = d.id
                     ORDER BY (role = 'owner') DESC, created_at LIMIT ${AVATAR_STACK}) m
               JOIN users u ON u.id = m.user_id
             ), '[]'::json) AS members
      FROM document_members me
      JOIN documents d ON d.id = me.document_id
      JOIN users o ON o.id = d.owner_id
      WHERE me.user_id = $1 AND ${where}
      ORDER BY ${order}
      LIMIT ${limit}
      `,
      params,
    );
  }
}

function toSummary(row: SummaryRow): DocumentSummary {
  return {
    id: row.id,
    title: row.title,
    preview: row.preview,
    role: row.role,
    owner: row.owner,
    members: row.members,
    memberCount: row.member_count,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.content_updated_at).toISOString(),
    lastOpenedAt: row.last_opened_at ? new Date(row.last_opened_at).toISOString() : null,
  };
}

function encodeCursor(updatedAt: string, id: string): string {
  return Buffer.from(JSON.stringify([updatedAt, id])).toString('base64url');
}

function decodeCursor(cursor: string): { updatedAt: string; id: string } | null {
  try {
    const [updatedAt, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as [string, string];
    if (Number.isNaN(Date.parse(updatedAt)) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
    return { updatedAt, id };
  } catch {
    return null;
  }
}
