import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import * as Y from 'yjs';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { DocumentAccessService } from '../documents/document-access.service.js';
import { DocumentRegistry } from './document-registry.service.js';
import { applyTextDiff, BODY_KEY, readDocument, TITLE_KEY } from './document-schema.js';
import { DocumentStore } from './document-store.service.js';
import { CreateVersionDto } from './dto/create-version.dto.js';
import { RenameDocumentDto } from './dto/rename-document.dto.js';
import { toVersionSummary, type VersionDetail, type VersionSummary } from './dto/version.response.js';

/**
 * Content and history over plain HTTP: reading a document without a socket,
 * named versions, and non-destructive restore. Every write here goes through
 * DocumentRegistry.applyServerChange, i.e. the same CRDT path as live edits.
 */
@Controller('documents/:id')
export class HistoryController {
  constructor(
    private readonly access: DocumentAccessService,
    private readonly store: DocumentStore,
    private readonly registry: DocumentRegistry,
  ) {}

  @Get('content')
  async content(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.access.assert(id, user.userId, 'read');
    const live = this.registry.get(id);
    if (live) return readDocument(live.doc);
    return readDocument(toDoc((await this.store.load(id)).state));
  }

  /** Rename = a CRDT edit of the title text, so it merges with offline renames. */
  @Put('title')
  @HttpCode(HttpStatus.NO_CONTENT)
  async rename(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RenameDocumentDto,
  ): Promise<void> {
    await this.access.assert(id, user.userId, 'edit');
    await this.registry.applyServerChange(id, user.userId, (doc) => applyTextDiff(doc.getText(TITLE_KEY), dto.title));
  }

  @Get('versions')
  async list(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string): Promise<VersionSummary[]> {
    await this.access.assert(id, user.userId, 'read');
    return (await this.store.listSnapshots(id)).map(toVersionSummary);
  }

  /** Pin the current state as a named version. */
  @Post('versions')
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateVersionDto,
  ): Promise<VersionSummary> {
    await this.access.assert(id, user.userId, 'edit');
    const snapshot = await this.store.snapshot(id, {
      kind: 'manual',
      label: dto.label ?? null,
      createdBy: user.userId,
      force: true,
    });
    return toVersionSummary(snapshot!);
  }

  @Get('versions/:versionId')
  async get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId') versionId: string,
  ): Promise<VersionDetail> {
    await this.access.assert(id, user.userId, 'read');
    const { snapshot, state } = await this.store.getSnapshotState(id, parseVersionId(versionId));
    return { ...toVersionSummary(snapshot), ...readDocument(toDoc(state)) };
  }

  /**
   * Restore is *forward-only*: we compute the edit that turns today's text
   * into the old text and apply it as a new change. History is never
   * rewritten, collaborators editing right now merge with it normally, and
   * the restore itself can be undone by restoring the "pre-restore" version
   * we pin first.
   */
  @Post('versions/:versionId/restore')
  @HttpCode(HttpStatus.NO_CONTENT)
  async restore(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId') versionId: string,
  ): Promise<void> {
    await this.access.assert(id, user.userId, 'edit');
    const { state } = await this.store.getSnapshotState(id, parseVersionId(versionId));
    const target = readDocument(toDoc(state));

    await this.store.snapshot(id, { kind: 'pre-restore', createdBy: user.userId, force: true });
    await this.registry.applyServerChange(id, user.userId, (doc) => {
      applyTextDiff(doc.getText(TITLE_KEY), target.title);
      applyTextDiff(doc.getText(BODY_KEY), target.body);
    });
  }
}

function toDoc(state: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  return doc;
}

function parseVersionId(raw: string): string {
  if (!/^\d{1,18}$/.test(raw)) return '0'; // 404s via the store lookup
  return raw;
}
