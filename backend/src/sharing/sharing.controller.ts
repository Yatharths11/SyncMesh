import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { AddMemberDto } from './dto/add-member.dto.js';
import { CreateShareLinkDto } from './dto/create-share-link.dto.js';
import { UpdateMemberDto } from './dto/update-member.dto.js';
import { SharingService } from './sharing.service.js';

/** Collaborators and invite links of one document. */
@Controller('documents/:id')
export class SharingController {
  constructor(private readonly sharing: SharingService) {}

  @Get('members')
  listMembers(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sharing.listMembers(user.userId, id);
  }

  @Post('members')
  addMember(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AddMemberDto) {
    return this.sharing.addMemberByEmail(user.userId, id, dto);
  }

  @Patch('members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  updateMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) targetId: string,
    @Body() dto: UpdateMemberDto,
  ) {
    return this.sharing.updateMemberRole(user.userId, id, targetId, dto.role);
  }

  @Delete('members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) targetId: string,
  ) {
    return this.sharing.removeMember(user.userId, id, targetId);
  }

  @Get('share-links')
  listLinks(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sharing.listLinks(user.userId, id);
  }

  @Post('share-links')
  createLink(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateShareLinkDto,
  ) {
    return this.sharing.createLink(user.userId, id, dto);
  }

  @Delete('share-links/:linkId')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeLink(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ) {
    return this.sharing.revokeLink(user.userId, id, linkId);
  }
}
