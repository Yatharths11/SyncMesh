import { Transform } from 'class-transformer';
import { IsEmail, IsIn } from 'class-validator';
import type { InviteRole } from '../entities/share-link.entity.js';

export class AddMemberDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email: string;

  @IsIn(['editor', 'viewer'])
  role: InviteRole;
}
