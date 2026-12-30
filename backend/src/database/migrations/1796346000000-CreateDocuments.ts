import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDocuments1796346000000 implements MigrationInterface {
  name = 'CreateDocuments1796346000000';

  async up(q: QueryRunner): Promise<void> {
    // Trigram index makes `title ILIKE '%term%'` search index-backed.
    await q.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);

    await q.query(`
      CREATE TABLE documents (
        id                  uuid PRIMARY KEY,
        owner_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title               varchar(200) NOT NULL DEFAULT '',
        preview             varchar(280) NOT NULL DEFAULT '',
        created_at          timestamptz  NOT NULL DEFAULT now(),
        content_updated_at  timestamptz  NOT NULL DEFAULT now(),
        deleted_at          timestamptz
      )
    `);
    await q.query(`CREATE INDEX idx_documents_title_trgm ON documents USING gin (title gin_trgm_ops)`);

    await q.query(`
      CREATE TABLE document_members (
        document_id     uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role            varchar(10) NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
        created_at      timestamptz NOT NULL DEFAULT now(),
        last_opened_at  timestamptz,
        PRIMARY KEY (document_id, user_id)
      )
    `);
    // "My documents" and "my recents" both start from the user.
    await q.query(`CREATE INDEX idx_document_members_user ON document_members (user_id, last_opened_at DESC NULLS LAST)`);
    // Exactly one owner per document, enforced by the database.
    await q.query(`CREATE UNIQUE INDEX ux_document_members_one_owner ON document_members (document_id) WHERE role = 'owner'`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE document_members`);
    await q.query(`DROP TABLE documents`);
  }
}
