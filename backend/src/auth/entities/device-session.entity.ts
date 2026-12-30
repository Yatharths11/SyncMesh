import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';

export type SessionRevokeReason = 'logout' | 'revoked_by_user' | 'refresh_token_reuse' | 'expired';

/**
 * One row per signed-in device. The refresh token is bound to this row, so
 * revoking a session kills that device's ability to mint new access tokens,
 * and a Redis deny-list entry kills its current access token immediately.
 */
@Entity({ name: 'device_sessions' })
export class DeviceSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Column({ name: 'device_name', type: 'varchar', length: 120 })
  deviceName: string;

  @Column({ type: 'varchar', length: 20 })
  platform: string;

  @Column({ name: 'user_agent', type: 'varchar', length: 512, nullable: true })
  userAgent: string | null;

  @Column({ name: 'ip_address', type: 'varchar', length: 64, nullable: true })
  ipAddress: string | null;

  /** SHA-256 of the current refresh secret. The secret itself is never stored. */
  @Column({ name: 'refresh_token_hash', type: 'char', length: 64, select: false })
  refreshTokenHash: string;

  /** Hash of the secret this one replaced; presenting it again means theft. */
  @Column({ name: 'previous_refresh_token_hash', type: 'char', length: 64, nullable: true, select: false })
  previousRefreshTokenHash: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'last_used_at', type: 'timestamptz' })
  lastUsedAt: Date;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ name: 'revoke_reason', type: 'varchar', length: 32, nullable: true })
  revokeReason: SessionRevokeReason | null;
}
