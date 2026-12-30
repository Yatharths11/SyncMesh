import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { DocumentRegistry } from './document-registry.service.js';
import { DocumentStore } from './document-store.service.js';
import { DocumentSnapshot } from './entities/document-snapshot.entity.js';
import { DocumentUpdate } from './entities/document-update.entity.js';
import { HistoryController } from './history.controller.js';
import { SyncBus } from './sync-bus.service.js';
import { SyncGateway } from './sync.gateway.js';

@Module({
  imports: [AuthModule, DocumentsModule, TypeOrmModule.forFeature([DocumentUpdate, DocumentSnapshot])],
  controllers: [HistoryController],
  providers: [DocumentStore, SyncBus, DocumentRegistry, SyncGateway],
  exports: [DocumentRegistry],
})
export class SyncModule {}
