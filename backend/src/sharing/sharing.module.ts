import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DocumentsModule } from '../documents/documents.module.js';
import { UsersModule } from '../users/users.module.js';
import { ShareLink } from './entities/share-link.entity.js';
import { InvitesController } from './invites.controller.js';
import { SharingController } from './sharing.controller.js';
import { SharingService } from './sharing.service.js';

@Module({
  imports: [DocumentsModule, UsersModule, TypeOrmModule.forFeature([ShareLink])],
  controllers: [SharingController, InvitesController],
  providers: [SharingService],
})
export class SharingModule {}
