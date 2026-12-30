import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { DocumentMember } from './document-member.entity.js';

/**
 * Document *metadata*. The content itself is a Yjs CRDT stored as an update
 * log + snapshots (see sync/entities). `title` and `preview` are denormalised
 * from the CRDT after each change so the list screen and search never need
 * to decode a Y.Doc.
 */
@Entity({ name: 'documents' })
export class Document {
  /** UUIDs are generated on the client too, so a doc created offline keeps its id. */
  @PrimaryColumn('uuid')
  id: string;

  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'owner_id' })
  owner?: User;

  @Column({ type: 'varchar', length: 200, default: '' })
  title: string;

  @Column({ type: 'varchar', length: 280, default: '' })
  preview: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  /** Last time the *content* changed (not metadata), driven by the sync layer. */
  @Column({ name: 'content_updated_at', type: 'timestamptz', default: () => 'now()' })
  contentUpdatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @OneToMany(() => DocumentMember, (m) => m.document)
  members?: DocumentMember[];
}
