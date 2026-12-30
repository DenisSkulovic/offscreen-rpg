import type { TestDatabase } from '@offscreen/db/test-database';

/** A story of 3,000 ended attempts and two that are not, among very many of other stories. */
export const BUSY_STORY = 'bbbbbbbb-0000-4000-8000-000000000000';
/** The unfinished attempts of all other stories, one each. */
const OTHERS_UNFINISHED = 2000;

/** Triggers are off so that the rows need no story, turn or operation. */
export async function seedAttemptVolume(admin: TestDatabase['admin']) {
  await admin.query(`
    SET session_replication_role = replica;

    CREATE TEMPORARY TABLE seeded AS
    SELECT
      md5('story' || story)::uuid AS story_id,
      gen_random_uuid() AS step_id,
      base,
      CASE
        WHEN base = 1 THEN 'admitted'
        ELSE 'published'
      END AS state
    FROM
      generate_series(1, ${String(OTHERS_UNFINISHED)}) AS story
      CROSS JOIN generate_series(1, 10) AS base
    UNION ALL
    SELECT
      '${BUSY_STORY}'::uuid,
      gen_random_uuid(),
      base,
      CASE base
        WHEN 1 THEN 'admitted'
        WHEN 2 THEN 'running'
        ELSE 'published'
      END
    FROM
      generate_series(1, 3002) AS base;

    INSERT INTO
      story_step (id, story_id, base, kind, configuration_revision, capture)
    SELECT
      step_id,
      story_id,
      base,
      'continuation',
      1,
      '{}'
    FROM
      seeded;

    INSERT INTO
      story_attempt (id, story_id, step_id, "number", state, actor_id, operation_id, cap_microusd, start_deadline)
    SELECT
      gen_random_uuid(),
      story_id,
      step_id,
      1,
      state,
      'alice',
      gen_random_uuid(),
      1,
      now()
    FROM
      seeded;

    SET session_replication_role = origin;

    ANALYZE story_step, story_attempt;
  `);
}
