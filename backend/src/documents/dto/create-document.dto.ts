import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateDocumentDto {
  /**
   * Optional client-generated id. Offline-first clients create documents
   * locally and register them on reconnect; reusing the id makes that call
   * idempotent and keeps every local reference valid.
   */
  @IsOptional()
  @IsUUID('4')
  id?: string;

  /** Initial list title only; the authoritative title lives in the CRDT. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(200)
  title?: string;
}
