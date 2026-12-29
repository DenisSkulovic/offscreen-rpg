import type { Client } from 'pg';

/**
 * Alice takes part in 20,000 stories and may not read the newest 5,000 of them; a thousand others
 * take part in 20 each. Triggers are off so that the stories need no Library.
 */
export async function seedMemberships(admin: Client) {
  await admin.query(`
    SET session_replication_role = replica;

    CREATE TEMPORARY TABLE seeded AS
    SELECT
      gen_random_uuid() AS story_id,
      number
    FROM
      generate_series(1, 40000) AS number;

    INSERT INTO
      story (id, title, lifecycle, managed_collection_id, current_configuration_revision)
    SELECT
      story_id,
      'A story',
      'active',
      gen_random_uuid(),
      1
    FROM
      seeded;

    INSERT INTO
      story_member (id, story_id, user_id, can_admin, can_read, can_play, created_at)
    SELECT
      gen_random_uuid(),
      story_id,
      CASE
        WHEN number <= 20000 THEN 'alice'
        ELSE 'other-' || (number % 1000)
      END,
      FALSE,
      number <= 15000
      OR number > 20000,
      TRUE,
      -- Three in a row begin at one moment, so that the story id has to break ties.
      timestamptz '2026-01-01' + (number / 3) * interval '1 second'
    FROM
      seeded;

    SET session_replication_role = origin;

    ANALYZE story, story_member;
  `);
}
