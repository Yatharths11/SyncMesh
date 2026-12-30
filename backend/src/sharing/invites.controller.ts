import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { InviteTokenDto } from './dto/accept-invite.dto.js';
import { SharingService } from './sharing.service.js';

/**
 * Invite redemption, used by the app when it opens a `syncmesh://invite/<token>`
 * deep link. Tokens go in the body (not the URL path) so they don't end up in
 * access logs. Throttled because tokens are bearer secrets.
 */
@Controller('invites')
@Throttle({ default: { limit: 20, ttl: 60_000 } })
export class InvitesController {
  constructor(private readonly sharing: SharingService) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  preview(@CurrentUser() user: AuthenticatedUser, @Body() dto: InviteTokenDto) {
    return this.sharing.previewInvite(user.userId, dto.token);
  }

  @Post('accept')
  @HttpCode(HttpStatus.OK)
  accept(@CurrentUser() user: AuthenticatedUser, @Body() dto: InviteTokenDto) {
    return this.sharing.acceptInvite(user.userId, dto.token);
  }
}
