import type { DataSourceOptions } from 'typeorm';

/**
 * Shared by the Nest app and the TypeORM CLI (data-source.ts) so migrations
 * always run against exactly the configuration the app uses.
 *
 * `synchronize` is off everywhere: the schema only ever changes through
 * reviewed migrations in ./migrations.
 */
export function buildDataSourceOptions(databaseUrl: string): DataSourceOptions {
  const here = import.meta.dirname;
  return {
    type: 'postgres',
    url: databaseUrl,
    entities: [`${here}/../**/*.entity.js`],
    migrations: [`${here}/migrations/*.js`],
    migrationsTableName: 'schema_migrations',
    synchronize: false,
    logging: ['error', 'warn', 'migration'],
    extra: { max: 20 },
  };
}
