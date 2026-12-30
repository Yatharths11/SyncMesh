import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUsersAndSessions1796342400000 implements MigrationInterface {
  name = 'CreateUsersAndSessions1796342400000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);

    await q.query(`
      CREATE TABLE users (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email           varchar(320) NOT NULL,
        display_name    varchar(80)  NOT NULL,
        password_hash   varchar(255) NOT NULL,
        avatar_color    varchar(9)   NOT NULL,
        created_at      timestamptz  NOT NULL DEFAULT now(),
        updated_at      timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT users_email_lowercase CHECK (email = lower(email))
      )
    `);
    await q.query(`CREATE UNIQUE INDEX ux_users_email ON users (email)`);

    await q.query(`
      CREATE TABLE device_sessions (
        id                           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id                      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        device_name                  varchar(120) NOT NULL,
        platform                     varchar(20)  NOT NULL,
        user_agent                   varchar(512),
        ip_address                   varchar(64),
        refresh_token_hash           char(64) NOT NULL,
        previous_refresh_token_hash  char(64),
        created_at                   timestamptz NOT NULL DEFAULT now(),
        last_used_at                 timestamptz NOT NULL DEFAULT now(),
        expires_at                   timestamptz NOT NULL,
        revoked_at                   timestamptz,
        revoke_reason                varchar(32)
      )
    `);
    // The session list only ever shows a user's live sessions.
    await q.query(`
      CREATE INDEX idx_device_sessions_user_active
        ON device_sessions (user_id, last_used_at DESC)
        WHERE revoked_at IS NULL
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE device_sessions`);
    await q.query(`DROP TABLE users`);
  }
}
