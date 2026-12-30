import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import type { InviteRole } from '../entities/share-link.entity.js';

export class CreateShareLinkDto {
  @IsIn(['editor', 'viewer'])
  role: InviteRole;

  /** Omit for a link that never expires. Max 30 days. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24 * 30)
  expiresInHours?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  maxUses?: number;
}
