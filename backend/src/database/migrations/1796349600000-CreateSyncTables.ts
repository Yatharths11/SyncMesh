import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSyncTables1796349600000 implements MigrationInterface {
  name = 'CreateSyncTables1796349600000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE document_updates (
        id           bigserial PRIMARY KEY,
        document_id  uuid  NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        update       bytea NOT NULL,
        user_id      uuid  REFERENCES users(id) ON DELETE SET NULL,
        created_at   timestamptz NOT NULL DEFAULT now()
      )
    `);
    // Load path: "updates of doc D after snapshot S", always a range scan.
    await q.query(`CREATE INDEX idx_document_updates_doc_id ON document_updates (document_id, id)`);

    await q.query(`
      CREATE TABLE document_snapshots (
        id              bigserial PRIMARY KEY,
        document_id     uuid   NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        state           bytea  NOT NULL,
        upto_update_id  bigint NOT NULL,
        kind            varchar(16) NOT NULL CHECK (kind IN ('auto', 'manual', 'pre-restore')),
        label           varchar(120),
        created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at      timestamptz NOT NULL DEFAULT now()
      )
    `);
    await q.query(`CREATE INDEX idx_document_snapshots_doc ON document_snapshots (document_id, upto_update_id DESC, id DESC)`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE document_snapshots`);
    await q.query(`DROP TABLE document_updates`);
  }
}
