import type { TestDatabase } from '@offscreen/db/test-database';

/** A story of 3,000 passages among 2,000 of ten, and two illustrations of every tenth passage. */
export const LONG_STORY = 'aaaaaaaa-0000-4000-8000-000000000000';
export const LONG_STORY_PASSAGES = 3000;

/** Triggers are off so that the rows need no story, step or text. */
export async function seedReadingVolume(admin: TestDatabase['admin']) {
  await admin.query(`
    SET session_replication_role = replica;

    CREATE TEMPORARY TABLE seeded AS
    SELECT
      md5('story' || story)::uuid AS story_id,
      number
    FROM
      generate_series(1, 2000) AS story
      CROSS JOIN generate_series(1, 10) AS number
    UNION ALL
    SELECT
      '${LONG_STORY}'::uuid,
      number
    FROM
      generate_series(1, ${String(LONG_STORY_PASSAGES)}) AS number;

    INSERT INTO
      story_passage (story_id, "number", title, text_id, options, profile_revision, at_hand, step_id)
    SELECT
      story_id,
      number,
      'Passage',
      gen_random_uuid(),
      '[]',
      1,
      '[]',
      gen_random_uuid()
    FROM
      seeded;

    CREATE TEMPORARY TABLE drawn AS
    SELECT
      gen_random_uuid() AS job_id,
      story_id,
      number,
      attempt
    FROM
      seeded
      CROSS JOIN generate_series(1, 2) AS attempt
    WHERE
      number % 10 = 1;

    INSERT INTO
      model_image_job (
        id, operation_id, consumer, subject, route, state, submission, deadline,
        content_type, width, height, byte_size, image_sha256
      )
    SELECT
      job_id,
      gen_random_uuid(),
      'story',
      'subject',
      'route',
      'delivered',
      'accepted',
      now(),
      'image/png',
      1,
      1,
      1,
      md5(job_id::text) || md5(job_id::text)
    FROM
      drawn;

    INSERT INTO
      story_illustration_offer (story_id, passage_number, number)
    SELECT DISTINCT
      story_id,
      number,
      1
    FROM
      drawn;

    INSERT INTO
      story_illustration (id, story_id, passage_number, offer_number, actor_id, job_id, state, created_at)
    SELECT
      gen_random_uuid(),
      story_id,
      number,
      1,
      'alice',
      job_id,
      CASE
        WHEN attempt = 1 THEN 'failed'
        ELSE 'shown'
      END,
      timestamptz '2026-01-01' + attempt * interval '1 minute'
    FROM
      drawn;

    SET session_replication_role = origin;

    ANALYZE story_passage, story_illustration, model_image_job;
  `);
}
