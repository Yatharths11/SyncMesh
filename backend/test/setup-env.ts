// Runs before any test module is imported, so ConfigModule sees these values.
process.loadEnvFile?.(`${import.meta.dirname}/../.env`);
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'warn';
process.env.DOC_IDLE_EVICT_MS = '200';
process.env.SNAPSHOT_EVERY_N_UPDATES = '10';
