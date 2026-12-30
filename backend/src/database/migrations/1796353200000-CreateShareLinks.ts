import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateShareLinks1796353200000 implements MigrationInterface {
  name = 'CreateShareLinks1796353200000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE share_links (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        document_id  uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        token_hash   char(64) NOT NULL,
        role         varchar(10) NOT NULL CHECK (role IN ('editor', 'viewer')),
        created_by   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at   timestamptz NOT NULL DEFAULT now(),
        expires_at   timestamptz,
        max_uses     int CHECK (max_uses IS NULL OR max_uses > 0),
        use_count    int NOT NULL DEFAULT 0,
        revoked_at   timestamptz
      )
    `);
    await q.query(`CREATE UNIQUE INDEX ux_share_links_token ON share_links (token_hash)`);
    await q.query(`CREATE INDEX idx_share_links_doc ON share_links (document_id) WHERE revoked_at IS NULL`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE share_links`);
  }
}
