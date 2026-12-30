import { IsIn } from 'class-validator';
import type { InviteRole } from '../entities/share-link.entity.js';

export class UpdateMemberDto {
  @IsIn(['editor', 'viewer'])
  role: InviteRole;
}
