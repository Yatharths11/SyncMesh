import { Transform } from 'class-transformer';
import { IsString, MaxLength } from 'class-validator';

export class RenameDocumentDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(200)
  title: string;
}
