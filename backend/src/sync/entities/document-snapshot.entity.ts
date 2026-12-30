import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type SnapshotKind = 'auto' | 'manual' | 'pre-restore';

/**
 * A full document state = merge(previous snapshot, every update with
 * id <= uptoUpdateId). Loading a document reads the newest snapshot plus the
 * (short) tail of updates after it, so load time doesn't grow with history.
 * Older snapshots are kept: they are the version history.
 */
@Entity({ name: 'document_snapshots' })
export class DocumentSnapshot {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'document_id', type: 'uuid' })
  documentId: string;

  /** Y.encodeStateAsUpdate of the merged state. */
  @Column({ type: 'bytea', select: false })
  state: Buffer;

  @Column({ name: 'upto_update_id', type: 'bigint' })
  uptoUpdateId: string;

  @Column({ type: 'varchar', length: 16 })
  kind: SnapshotKind;

  @Column({ type: 'varchar', length: 120, nullable: true })
  label: string | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
