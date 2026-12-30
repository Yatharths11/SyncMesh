import { Injectable, UnauthorizedException } from '@nestjs/common';
import { toUserResponse, type UserResponse } from '../users/dto/user.response.js';
import { UsersService } from '../users/users.service.js';
import type { TokenPair } from './auth.types.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { DeviceSession } from './entities/device-session.entity.js';
import { PasswordService } from './password.service.js';
import { type RequestContext, SessionsService } from './sessions.service.js';
import { TokenService } from './token.service.js';

export interface AuthResult {
  user: UserResponse;
  sessionId: string;
  tokens: TokenPair;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
    private readonly tokens: TokenService,
  ) {}

  async register(dto: RegisterDto, ctx: RequestContext): Promise<AuthResult> {
    const user = await this.users.create({
      email: dto.email,
      displayName: dto.displayName,
      passwordHash: await this.passwords.hash(dto.password),
    });
    const { session, refreshToken } = await this.sessions.create(user.id, dto, ctx);
    return { user: toUserResponse(user), sessionId: session.id, tokens: this.issue(session, refreshToken) };
  }

  async login(dto: LoginDto, ctx: RequestContext): Promise<AuthResult> {
    const user = await this.users.findByEmailWithSecret(dto.email);
    // Always run a verify (against a dummy hash if needed) so response time
    // doesn't reveal whether the email is registered.
    const ok = await this.passwords.verify(user?.passwordHash, dto.password);
    if (!user || !ok) throw new UnauthorizedException('Incorrect email or password');

    const { session, refreshToken } = await this.sessions.create(user.id, dto, ctx);
    return { user: toUserResponse(user), sessionId: session.id, tokens: this.issue(session, refreshToken) };
  }

  async refresh(refreshToken: string, ctx: RequestContext): Promise<TokenPair> {
    const { session, refreshToken: next } = await this.sessions.rotate(refreshToken, ctx);
    return this.issue(session, next);
  }

  private issue(session: DeviceSession, refreshToken: string): TokenPair {
    const access = this.tokens.signAccessToken(session.userId, session.id);
    return {
      accessToken: access.token,
      accessTokenExpiresIn: access.expiresIn,
      refreshToken,
      refreshTokenExpiresAt: session.expiresAt.toISOString(),
    };
  }
}
