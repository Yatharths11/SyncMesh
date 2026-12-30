import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class ListDocumentsQuery {
  /** Case-insensitive title search. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  q?: string;

  /** `updated`: everything, newest content first. `recent`: what *I* opened lately. */
  @IsOptional()
  @IsIn(['updated', 'recent'])
  sort: 'updated' | 'recent' = 'updated';

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 30;

  /** Opaque keyset cursor from the previous page (sort=updated only). */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;
}
