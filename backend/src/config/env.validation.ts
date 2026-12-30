import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

/**
 * The single source of truth for which environment variables the API needs.
 * Validated once at boot: a misconfigured instance refuses to start instead of
 * failing on the first request that touches the missing value.
 */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @Transform(({ value }) => Number(value))
  @IsInt()
  PORT = 3000;

  @IsString()
  INSTANCE_NAME = 'api-local';

  @IsString()
  CORS_ORIGINS = '';

  @IsString()
  LOG_LEVEL = 'info';

  @IsString()
  DATABASE_URL: string;

  @IsString()
  REDIS_URL: string;

  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  RUN_MIGRATIONS = false;

  @IsString()
  @MinLength(32, { message: 'JWT_ACCESS_SECRET must be at least 32 characters' })
  JWT_ACCESS_SECRET: string;

  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(60)
  @Max(3600)
  JWT_ACCESS_TTL_SECONDS = 900;

  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(365)
  REFRESH_TOKEN_TTL_DAYS = 30;

  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(10)
  SNAPSHOT_EVERY_N_UPDATES = 200;

  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(0)
  DOC_IDLE_EVICT_MS = 30_000;

  @IsOptional()
  @IsString()
  INVITE_LINK_BASE = 'syncmesh://invite';
}

export function validateEnv(raw: Record<string, unknown>): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, raw, {
    exposeDefaultValues: true,
  });
  const errors = validateSync(env, { skipMissingProperties: false });
  if (errors.length > 0) {
    const details = errors
      .map((e) => `  - ${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return env;
}
