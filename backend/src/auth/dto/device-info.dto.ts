import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length } from 'class-validator';

export const PLATFORMS = ['ios', 'android', 'web', 'other'] as const;
export type Platform = (typeof PLATFORMS)[number];

/** Sent on login/signup so the session list can say "Pixel 8 · Android". */
export class DeviceInfoDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 120)
  deviceName?: string;

  @IsOptional()
  @IsIn(PLATFORMS)
  platform?: Platform;
}
