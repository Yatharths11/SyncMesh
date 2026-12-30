import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Append-only log of every Yjs update the server accepted. Rows are never
 * modified. Together with the latest snapshot this *is* the document; it
 * also doubles as the audit trail for history.
 */
@Entity({ name: 'document_updates' })
export class DocumentUpdate {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string; // bigint comes back as string from pg

  @Column({ name: 'document_id', type: 'uuid' })
  documentId: string;

  /** Binary Yjs update (v1 encoding). */
  @Column({ type: 'bytea' })
  update: Buffer;

  /** Who sent it; null for server-originated changes (e.g. restore). */
  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
