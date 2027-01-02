// The accounts and stories of `pnpm dev:load:pages` (DEV-95), and what the database counts.
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';

/** So many pages watch the first story in the scene of a story that changes often. */
export const BUSY_PAGES = 10;

export interface Account {
  readonly token: string;
  readonly storyId: string;
}

export class LoadData {
  private readonly admin: Client;
  /** The applications' login, whose statements are counted. */
  private readonly login: string;

  constructor(admin: Client, login: string) {
    this.admin = admin;
    this.login = login;
  }

  /** `count` accounts, each signed in and owning one story; the first ones also read the first. */
  async seed(count: number): Promise<readonly Account[]> {
    const accounts = Array.from({ length: count }, () => ({
      token: randomUUID(),
      storyId: randomUUID(),
    }));
    const tokens = accounts.map((account) => account.token);
    const stories = accounts.map((account) => account.storyId);
    // A story needs no Library or passage to be read, so the foreign keys are off.
    await this.admin.query('SET session_replication_role = replica');
    await this.admin.query(
      `INSERT INTO "user" SELECT 'u' || n, 'N', 'u' || n || '@load.invalid', true, NULL, now(), now()
       FROM generate_series(1, $1) n`,
      [count],
    );
    await this.admin.query(
      `INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id)
       SELECT 's' || n, now() + interval '1 day', token, now(), now(), 'u' || n
       FROM unnest($1::text[]) WITH ORDINALITY AS t(token, n)`,
      [tokens],
    );
    await this.admin.query(
      `INSERT INTO story (id, title, lifecycle, managed_collection_id, current_configuration_revision)
       SELECT id, 'v0', 'active', gen_random_uuid(), 1 FROM unnest($1::uuid[]) id`,
      [stories],
    );
    await this.admin.query(
      `INSERT INTO story_setting (story_id, mode, inspect) SELECT id, 'scripted', false FROM unnest($1::uuid[]) id`,
      [stories],
    );
    await this.admin.query(
      `INSERT INTO story_member (id, story_id, user_id, can_admin, can_read, can_play)
       SELECT gen_random_uuid(), id, 'u' || n, true, true, true
       FROM unnest($1::uuid[]) WITH ORDINALITY AS t(id, n)
       UNION ALL
       SELECT gen_random_uuid(), ($1::uuid[])[1], 'u' || n, false, true, false
       FROM generate_series(2, least($2::int, $3::int)) n`,
      [stories, BUSY_PAGES, count],
    );
    await this.admin.query('SET session_replication_role = origin');
    await this.admin.query('CREATE EXTENSION IF NOT EXISTS pg_stat_statements');
    await this.admin.query('VACUUM ANALYZE');
    return accounts;
  }

  /** One commit that gives the stories the title of `version`. */
  async retitle(storyIds: readonly string[], version: number): Promise<void> {
    await this.admin.query(
      'UPDATE story SET title = $1 WHERE id = ANY($2::uuid[])',
      [`v${String(version)}`, storyIds],
    );
  }

  /** The statements of the applications' login so far. */
  async countStatements(): Promise<number> {
    const { rows } = await this.admin.query<{ calls: string }>(
      `SELECT coalesce(sum(s.calls), 0) AS calls
       FROM pg_stat_statements s JOIN pg_roles r ON r.oid = s.userid WHERE r.rolname = $1`,
      [this.login],
    );
    return Number(rows[0]?.calls);
  }
}
