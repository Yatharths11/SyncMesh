import { Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { ClusterEventsService } from '../common/cluster/cluster-events.service.js';
import { AppConfig } from '../config/app-config.service.js';
import type { DeviceInfoDto } from './dto/device-info.dto.js';
import { DeviceSession, type SessionRevokeReason } from './entities/device-session.entity.js';
import {
  formatRefreshToken,
  generateRefreshSecret,
  hashesEqual,
  hashRefreshSecret,
  parseRefreshToken,
} from './refresh-token.js';
import { SessionRevocationCache } from './session-revocation.cache.js';

export interface RequestContext {
  ipAddress: string | null;
  userAgent: string | null;
}

export interface IssuedSession {
  session: DeviceSession;
  refreshToken: string;
}

const INVALID = 'Invalid or expired refresh token';

@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    @InjectRepository(DeviceSession) private readonly sessions: Repository<DeviceSession>,
    private readonly revocations: SessionRevocationCache,
    private readonly cluster: ClusterEventsService,
    private readonly config: AppConfig,
  ) {}

  async create(userId: string, device: DeviceInfoDto, ctx: RequestContext): Promise<IssuedSession> {
    const secret = generateRefreshSecret();
    const now = new Date();
    const session = await this.sessions.save(
      this.sessions.create({
        userId,
        deviceName: device.deviceName ?? 'Unknown device',
        platform: device.platform ?? 'other',
        userAgent: ctx.userAgent?.slice(0, 512) ?? null,
        ipAddress: ctx.ipAddress,
        refreshTokenHash: hashRefreshSecret(secret),
        previousRefreshTokenHash: null,
        lastUsedAt: now,
        expiresAt: new Date(now.getTime() + this.config.refreshTokenTtlMs),
        revokedAt: null,
        revokeReason: null,
      }),
    );
    return { session, refreshToken: formatRefreshToken(session.id, secret) };
  }

  /**
   * Exchanges a refresh token for a new one (rotation) and slides the expiry.
   *
   * Reuse detection: each rotation remembers the hash it replaced. If that old
   * token is ever presented again, two parties hold the same session (the
   * legitimate app and a thief who copied the token). We can't tell which is
   * which, so the whole session is revoked and both must sign in again.
   *
   * The swap is a compare-and-set UPDATE (`WHERE refresh_token_hash = old`),
   * so two concurrent refreshes with the same token can't both win.
   */
  async rotate(refreshToken: string, ctx: RequestContext): Promise<IssuedSession> {
    const parsed = parseRefreshToken(refreshToken);
    if (!parsed) throw new UnauthorizedException(INVALID);

    const session = await this.sessions
      .createQueryBuilder('s')
      .addSelect(['s.refreshTokenHash', 's.previousRefreshTokenHash'])
      .where('s.id = :id', { id: parsed.sessionId })
      .getOne();
    if (!session || session.revokedAt) throw new UnauthorizedException(INVALID);

    const presentedHash = hashRefreshSecret(parsed.secret);

    if (hashesEqual(session.previousRefreshTokenHash, presentedHash)) {
      this.logger.warn({ sessionId: session.id, userId: session.userId }, 'Refresh token reuse detected');
      await this.revoke(session.userId, session.id, 'refresh_token_reuse');
      throw new UnauthorizedException(INVALID);
    }
    if (!hashesEqual(session.refreshTokenHash, presentedHash)) {
      throw new UnauthorizedException(INVALID);
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      await this.revoke(session.userId, session.id, 'expired');
      throw new UnauthorizedException(INVALID);
    }

    const nextSecret = generateRefreshSecret();
    const now = new Date();
    const result = await this.sessions
      .createQueryBuilder()
      .update(DeviceSession)
      .set({
        refreshTokenHash: hashRefreshSecret(nextSecret),
        previousRefreshTokenHash: presentedHash,
        lastUsedAt: now,
        expiresAt: new Date(now.getTime() + this.config.refreshTokenTtlMs),
        ipAddress: ctx.ipAddress ?? session.ipAddress,
      })
      .where('id = :id AND refresh_token_hash = :hash AND revoked_at IS NULL', {
        id: session.id,
        hash: presentedHash,
      })
      .execute();

    if (result.affected !== 1) {
      // Someone rotated this exact token between our read and our write.
      throw new UnauthorizedException(INVALID);
    }
    session.lastUsedAt = now;
    return { session, refreshToken: formatRefreshToken(session.id, nextSecret) };
  }

  listActive(userId: string): Promise<DeviceSession[]> {
    return this.sessions.find({
      where: { userId, revokedAt: IsNull() },
      order: { lastUsedAt: 'DESC' },
    });
  }

  /** Revoke one of the user's sessions (scoped by user so ids can't be guessed across accounts). */
  async revoke(userId: string, sessionId: string, reason: SessionRevokeReason): Promise<void> {
    const result = await this.sessions.update(
      { id: sessionId, userId, revokedAt: IsNull() },
      { revokedAt: new Date(), revokeReason: reason },
    );
    if (result.affected === 0) {
      const exists = await this.sessions.existsBy({ id: sessionId, userId });
      if (!exists) throw new NotFoundException('Session not found');
      return; // Already revoked: idempotent.
    }
    await this.afterRevoke(userId, sessionId);
  }

  /** "Sign out everywhere else". Returns how many sessions were ended. */
  async revokeAllExcept(userId: string, keepSessionId: string): Promise<number> {
    const victims = await this.sessions
      .createQueryBuilder()
      .update(DeviceSession)
      .set({ revokedAt: () => 'now()', revokeReason: 'revoked_by_user' })
      .where('user_id = :userId AND id <> :keep AND revoked_at IS NULL', {
        userId,
        keep: keepSessionId,
      })
      .returning(['id'])
      .execute();
    const ids = (victims.raw as Array<{ id: string }>).map((r) => r.id);
    await Promise.all(ids.map((id) => this.afterRevoke(userId, id)));
    return ids.length;
  }

  private async afterRevoke(userId: string, sessionId: string): Promise<void> {
    await this.revocations.markRevoked(sessionId);
    // Lets every instance drop that device's live sockets right away.
    await this.cluster.publish({ type: 'session.revoked', userId, sessionId });
  }
}
