import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { DocumentsService } from './documents.service.js';
import { CreateDocumentDto } from './dto/create-document.dto.js';
import type { DocumentPage, DocumentSummary } from './dto/document.response.js';
import { ListDocumentsQuery } from './dto/list-documents.query.js';

/**
 * Document metadata. Content is *not* edited here: it flows through the
 * CRDT sync channel (WebSocket) or the content endpoints in the sync module,
 * so every change, from any path, merges the same way.
 */
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query() query: ListDocumentsQuery): Promise<DocumentPage> {
    return this.documents.list(user.userId, query);
  }

  /** 201 when created, 200 when an offline client re-sends a create that already landed. */
  @Post()
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateDocumentDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DocumentSummary> {
    const { created, document } = await this.documents.create(user.userId, dto);
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return document;
  }

  @Get(':id')
  get(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string): Promise<DocumentSummary> {
    return this.documents.getSummary(user.userId, id);
  }

  @Post(':id/open')
  @HttpCode(HttpStatus.NO_CONTENT)
  async open(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.documents.markOpened(user.userId, id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.documents.softDelete(user.userId, id);
  }
}
