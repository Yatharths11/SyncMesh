import {
  BadRequestException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource, IsNull, Repository } from 'typeorm';
import { ClusterEventsService } from '../common/cluster/cluster-events.service.js';
import { AppConfig } from '../config/app-config.service.js';
import { DocumentAccessService } from '../documents/document-access.service.js';
import { type DocumentRole, higherRole, roleAtLeast } from '../documents/document-role.js';
import { DocumentMember } from '../documents/entities/document-member.entity.js';
import { Document } from '../documents/entities/document.entity.js';
import { toPublicUser } from '../users/dto/user.response.js';
import { UsersService } from '../users/users.service.js';
import type { AddMemberDto } from './dto/add-member.dto.js';
import type { CreateShareLinkDto } from './dto/create-share-link.dto.js';
import {
  type CreatedShareLinkResponse,
  type InvitePreviewResponse,
  type MemberResponse,
  type ShareLinkResponse,
  toShareLinkResponse,
} from './dto/sharing.response.js';
import { type InviteRole, ShareLink } from './entities/share-link.entity.js';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class SharingService {
  constructor(
    @InjectRepository(ShareLink) private readonly links: Repository<ShareLink>,
    @InjectRepository(DocumentMember) private readonly members: Repository<DocumentMember>,
    @InjectDataSource() private readonly db: DataSource,
    private readonly access: DocumentAccessService,
    private readonly users: UsersService,
    private readonly cluster: ClusterEventsService,
    private readonly config: AppConfig,
  ) {}

  // ------------------------------------------------------------ invite links

  async createLink(actorId: string, documentId: string, dto: CreateShareLinkDto): Promise<CreatedShareLinkResponse> {
    const actorRole = await this.access.assert(documentId, actorId, 'invite');
    this.assertCanGrant(actorRole, dto.role);

    const token = randomBytes(32).toString('base64url');
    const link = await this.links.save(
      this.links.create({
        documentId,
        tokenHash: hashToken(token),
        role: dto.role,
        createdBy: actorId,
        expiresAt: dto.expiresInHours ? new Date(Date.now() + dto.expiresInHours * 3_600_000) : null,
        maxUses: dto.maxUses ?? null,
        useCount: 0,
        revokedAt: null,
      }),
    );
    return { ...toShareLinkResponse(link), token, url: `${this.config.inviteLinkBase}/${token}` };
  }

  async listLinks(actorId: string, documentId: string): Promise<ShareLinkResponse[]> {
    await this.access.assert(documentId, actorId, 'invite');
    const links = await this.links.find({
      where: { documentId, revokedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    return links.filter((l) => !isExhausted(l)).map(toShareLinkResponse);
  }

  async revokeLink(actorId: string, documentId: string, linkId: string): Promise<void> {
    const role = await this.access.assert(documentId, actorId, 'invite');
    const link = await this.links.findOneBy({ id: linkId, documentId });
    if (!link) throw new NotFoundException('Link not found');
    if (link.createdBy !== actorId && role !== 'owner') {
      throw new ForbiddenException('Only the owner or the link creator can revoke it');
    }
    await this.links.update({ id: linkId }, { revokedAt: new Date() });
  }

  async previewInvite(userId: string, token: string): Promise<InvitePreviewResponse> {
    const link = await this.findUsableLink(token);
    const [doc, inviter, existingRole] = await Promise.all([
      this.db.getRepository(Document).findOneByOrFail({ id: link.documentId }),
      this.users.getById(link.createdBy),
      this.access.getRole(link.documentId, userId),
    ]);
    return {
      documentId: doc.id,
      title: doc.title,
      role: link.role,
      invitedBy: toPublicUser(inviter),
      existingRole,
    };
  }

  /**
   * Redeems an invite. The link row is locked (FOR UPDATE) so `max_uses`
   * holds under concurrent redemption, and an existing member is never
   * downgraded by accepting a weaker link.
   */
  async acceptInvite(userId: string, token: string): Promise<{ documentId: string; role: DocumentRole }> {
    const result = await this.db.transaction(async (tx) => {
      const link = await tx
        .getRepository(ShareLink)
        .createQueryBuilder('l')
        .setLock('pessimistic_write')
        .innerJoin('l.document', 'd') // excludes soft-deleted documents
        .where('l.token_hash = :hash', { hash: hashToken(token) })
        .getOne();
      assertUsable(link);

      const members = tx.getRepository(DocumentMember);
      const existing = await members.findOneBy({ documentId: link.documentId, userId });
      if (existing) {
        const role = higherRole(existing.role, link.role);
        if (role !== existing.role) await members.update({ documentId: link.documentId, userId }, { role });
        return { documentId: link.documentId, role, changed: role !== existing.role };
      }

      await members.insert({ documentId: link.documentId, userId, role: link.role, lastOpenedAt: null });
      await tx.getRepository(ShareLink).increment({ id: link.id }, 'useCount', 1);
      return { documentId: link.documentId, role: link.role as DocumentRole, changed: true };
    });

    if (result.changed) {
      await this.cluster.publish({ type: 'document.access-changed', documentId: result.documentId, userId });
    }
    return { documentId: result.documentId, role: result.role };
  }

  // ----------------------------------------------------------------- members

  async listMembers(actorId: string, documentId: string): Promise<MemberResponse[]> {
    await this.access.assert(documentId, actorId, 'read');
    const rows = await this.members.find({
      where: { documentId },
      relations: { user: true },
      order: { createdAt: 'ASC' },
    });
    return rows
      .sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner'))
      .map((m) => ({
        ...toPublicUser(m.user!),
        email: m.user!.email,
        role: m.role,
        joinedAt: m.createdAt.toISOString(),
      }));
  }

  async addMemberByEmail(actorId: string, documentId: string, dto: AddMemberDto): Promise<MemberResponse> {
    const actorRole = await this.access.assert(documentId, actorId, 'invite');
    this.assertCanGrant(actorRole, dto.role);

    const user = await this.users.findByEmail(dto.email);
    if (!user) throw new NotFoundException('No SyncMesh account uses that email');

    const existing = await this.members.findOneBy({ documentId, userId: user.id });
    const role = existing ? higherRole(existing.role, dto.role) : dto.role;
    await this.members.upsert({ documentId, userId: user.id, role }, ['documentId', 'userId']);
    await this.cluster.publish({ type: 'document.access-changed', documentId, userId: user.id });

    const member = await this.members.findOneByOrFail({ documentId, userId: user.id });
    return { ...toPublicUser(user), email: user.email, role: member.role, joinedAt: member.createdAt.toISOString() };
  }

  async updateMemberRole(actorId: string, documentId: string, targetId: string, role: InviteRole): Promise<void> {
    await this.access.assert(documentId, actorId, 'manageMembers');
    const target = await this.members.findOneBy({ documentId, userId: targetId });
    if (!target) throw new NotFoundException('Member not found');
    if (target.role === 'owner') throw new BadRequestException("The owner's role can't be changed");
    await this.members.update({ documentId, userId: targetId }, { role });
    await this.cluster.publish({ type: 'document.access-changed', documentId, userId: targetId });
  }

  /** Owners remove anyone else; any non-owner member may remove themselves (leave). */
  async removeMember(actorId: string, documentId: string, targetId: string): Promise<void> {
    const actorRole = await this.access.assert(documentId, actorId, 'read');
    const target = await this.members.findOneBy({ documentId, userId: targetId });
    if (!target) throw new NotFoundException('Member not found');
    if (target.role === 'owner') throw new BadRequestException('The owner cannot be removed');
    if (targetId !== actorId && actorRole !== 'owner') {
      throw new ForbiddenException('Only the owner can remove other members');
    }
    await this.members.delete({ documentId, userId: targetId });
    // Kicks the removed user's open sockets out of the document everywhere.
    await this.cluster.publish({ type: 'document.access-changed', documentId, userId: targetId });
  }

  // ----------------------------------------------------------------- helpers

  /** Nobody can hand out more access than they have; editors can't mint owners. */
  private assertCanGrant(actorRole: DocumentRole, granted: InviteRole): void {
    if (!roleAtLeast(actorRole, granted)) {
      throw new ForbiddenException(`A ${actorRole} can't grant ${granted} access`);
    }
  }

  private async findUsableLink(token: string): Promise<ShareLink> {
    const link = await this.links
      .createQueryBuilder('l')
      .innerJoin('l.document', 'd')
      .where('l.token_hash = :hash', { hash: hashToken(token) })
      .getOne();
    assertUsable(link);
    return link;
  }
}

function isExhausted(link: ShareLink): boolean {
  return (
    (link.expiresAt !== null && link.expiresAt.getTime() <= Date.now()) ||
    (link.maxUses !== null && link.useCount >= link.maxUses)
  );
}

function assertUsable(link: ShareLink | null): asserts link is ShareLink {
  if (!link) throw new NotFoundException('This invite link is invalid');
  if (link.revokedAt || isExhausted(link)) throw new GoneException('This invite link has expired');
}
