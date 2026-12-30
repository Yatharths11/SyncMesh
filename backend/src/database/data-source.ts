import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from './typeorm.options.js';

/** Entry point for the TypeORM CLI (`npm run migration:*`). Reads DATABASE_URL from the env. */
process.loadEnvFile?.(`${import.meta.dirname}/../../.env`);

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');

export default new DataSource(buildDataSourceOptions(url));
