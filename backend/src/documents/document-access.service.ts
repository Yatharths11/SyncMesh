import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { can, type DocumentRole } from './document-role.js';
import { DocumentMember } from './entities/document-member.entity.js';

export type DocumentAction = keyof typeof can;

/**
 * The one place that answers "may user U do X to document D?". Both the REST
 * controllers and the WebSocket gateway go through it.
 */
@Injectable()
export class DocumentAccessService {
  constructor(@InjectRepository(DocumentMember) private readonly members: Repository<DocumentMember>) {}

  /** The user's role on a live (not deleted) document, or null if they have none. */
  async getRole(documentId: string, userId: string): Promise<DocumentRole | null> {
    const row = await this.members
      .createQueryBuilder('m')
      .innerJoin('m.document', 'd') // inner join hides soft-deleted docs
      .select('m.role', 'role')
      .where('m.document_id = :documentId AND m.user_id = :userId', { documentId, userId })
      .getRawOne<{ role: DocumentRole }>();
    return row?.role ?? null;
  }

  /**
   * Throws unless the user may perform `action`. Non-members get 404 rather
   * than 403 so document ids can't be probed for existence.
   */
  async assert(documentId: string, userId: string, action: DocumentAction): Promise<DocumentRole> {
    const role = await this.getRole(documentId, userId);
    if (!role) throw new NotFoundException('Document not found');
    if (!can[action](role)) {
      throw new ForbiddenException(`Your role (${role}) does not allow this`);
    }
    return role;
  }
}
