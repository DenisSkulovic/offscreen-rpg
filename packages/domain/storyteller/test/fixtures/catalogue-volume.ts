import type { Client } from 'pg';

/**
 * Four built-ins, 20,000 private profiles of 10,000 others, and the profiles of two people: `few`
 * owns three and `many` owns 1,000. Every profile has three revisions. `few` also reads 100 profiles
 * of others, which are not theirs to choose.
 */
export async function seedCatalogueVolume(
  admin: Client,
  { statisticsBeforeCustomProfiles = false } = {},
) {
  // With the built-ins alone counted, PostgreSQL takes every profile to have a `builtin_key`.
  const countProfiles = 'ANALYZE storyteller_profile;';
  await admin.query(`
    ALTER TABLE storyteller_profile
    SET
      (autovacuum_enabled = FALSE);

    CREATE TEMPORARY TABLE seeded AS
    SELECT
      gen_random_uuid() AS profile_id,
      number,
      CASE
        WHEN number <= 4 THEN NULL
        WHEN number <= 7 THEN 'few'
        WHEN number <= 1007 THEN 'many'
        ELSE 'other-' || (number % 10000)
      END AS owner,
      -- Ten share each moment, so that a page boundary can fall among equal times.
      TIMESTAMPTZ '2026-01-01' + (number / 10) * INTERVAL '1 second' AS created_at
    FROM
      generate_series(1, 21007) AS number;

    INSERT INTO
      storyteller_profile (id, kind, builtin_key, created_at)
    SELECT
      profile_id,
      CASE
        WHEN owner IS NULL THEN 'builtin'
        ELSE 'custom'
      END,
      CASE
        WHEN owner IS NULL THEN 'builtin-' || number
      END,
      created_at
    FROM
      seeded
    WHERE
      owner IS NULL;

    ${statisticsBeforeCustomProfiles ? countProfiles : ''}

    INSERT INTO
      storyteller_profile (id, kind, builtin_key, created_at)
    SELECT
      profile_id,
      CASE
        WHEN owner IS NULL THEN 'builtin'
        ELSE 'custom'
      END,
      CASE
        WHEN owner IS NULL THEN 'builtin-' || number
      END,
      created_at
    FROM
      seeded
    WHERE
      owner IS NOT NULL;

    INSERT INTO
      storyteller_profile_revision (
        id,
        profile_id,
        revision,
        name,
        description,
        body,
        body_sha256,
        created_by
      )
    SELECT
      gen_random_uuid(),
      profile_id,
      revision,
      'Name ' || number || ' ' || revision,
      'A profile',
      'Narrate plainly.',
      repeat('0', 64),
      'seeder'
    FROM
      seeded
      CROSS JOIN generate_series(1, 3) AS revision;

    INSERT INTO
      storyteller_profile_member (profile_id, user_id, role)
    SELECT
      profile_id,
      owner,
      'OWNER'
    FROM
      seeded
    WHERE
      owner IS NOT NULL;

    INSERT INTO
      storyteller_profile_member (profile_id, user_id, role)
    SELECT
      profile_id,
      'few',
      'READER'
    FROM
      seeded
    WHERE
      number BETWEEN 2000 AND 2099;

    ${statisticsBeforeCustomProfiles ? '' : countProfiles}

    ANALYZE storyteller_profile_revision;

    ANALYZE storyteller_profile_member;
  `);
}
