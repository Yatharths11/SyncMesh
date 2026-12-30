import { Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from './auth.types.js';
import { type SessionResponse, toSessionResponse } from './dto/session.response.js';
import { SessionsService } from './sessions.service.js';

/** Device management: "where am I signed in?" and remote sign-out. */
@Controller('auth/sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser): Promise<SessionResponse[]> {
    const sessions = await this.sessions.listActive(user.userId);
    return sessions.map((s) => toSessionResponse(s, user.sessionId));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<void> {
    await this.sessions.revoke(user.userId, id, id === user.sessionId ? 'logout' : 'revoked_by_user');
  }

  /** Sign out every device except the one making the request. */
  @Delete()
  async revokeOthers(@CurrentUser() user: AuthenticatedUser): Promise<{ revoked: number }> {
    return { revoked: await this.sessions.revokeAllExcept(user.userId, user.sessionId) };
  }
}
