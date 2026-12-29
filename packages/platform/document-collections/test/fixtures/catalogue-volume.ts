import type { Client } from 'pg';

/** The collections of the one who has thousands. */
export const MANY = 3000;
/** The collections of the one who has a few. */
export const FEW = 30;
/** The editions of the one collection that Bob owns besides and has retired. */
const RETIRED_EDITIONS = 5000;

/**
 * Alice owns 3,000 collections, Bob 30, and two thousand others 20 each. Every collection is at its
 * third edition. Bob has also retired one with a long history. Triggers are off so that the editions need no operations.
 */
export async function seedCatalogue(admin: Client) {
  await admin.query(`
    SET session_replication_role = replica;

    CREATE TEMPORARY TABLE seeded AS
    SELECT
      gen_random_uuid() AS collection_id,
      number,
      CASE
        WHEN number <= ${String(MANY)} THEN 'alice'
        WHEN number <= ${String(MANY + FEW)} THEN 'bob'
        ELSE 'other-' || (number % 2000)
      END AS user_id
    FROM
      generate_series(1, ${String(MANY + FEW + 40_000)}) AS number;

    INSERT INTO
      document_collection (id, creator_user_id, creation_operation_id, creation_digest, mode)
    SELECT
      collection_id,
      user_id,
      gen_random_uuid(),
      repeat('0', 64),
      'ordinary'
    FROM
      seeded;

    INSERT INTO
      collection_grant (collection_id, user_id, role)
    SELECT
      collection_id,
      user_id,
      'owner'
    FROM
      seeded;

    INSERT INTO
      collection_edition (collection_id, edition, title, operation_id)
    SELECT
      collection_id,
      edition,
      -- Titles repeat, so that the collection id has to break ties.
      CASE
        WHEN edition = 2 THEN 'Title ' || (number % 700)
        ELSE 'Earlier title'
      END,
      CASE
        WHEN edition > 0 THEN gen_random_uuid()
      END
    FROM
      seeded,
      generate_series(0, 2) AS edition;

    CREATE TEMPORARY TABLE retired AS
    SELECT
      gen_random_uuid() AS collection_id;

    INSERT INTO
      document_collection (
        id,
        creator_user_id,
        creation_operation_id,
        creation_digest,
        mode,
        retired_at
      )
    SELECT
      collection_id,
      'bob',
      gen_random_uuid(),
      repeat('0', 64),
      'ordinary',
      now()
    FROM
      retired;

    INSERT INTO
      collection_grant (collection_id, user_id, role)
    SELECT
      collection_id,
      'bob',
      'owner'
    FROM
      retired;

    INSERT INTO
      collection_edition (collection_id, edition, title, operation_id)
    SELECT
      collection_id,
      edition,
      'Retired title',
      CASE
        WHEN edition > 0 THEN gen_random_uuid()
      END
    FROM
      retired,
      generate_series(0, ${String(RETIRED_EDITIONS)}) AS edition;

    SET session_replication_role = origin;

    ANALYZE document_collection, collection_grant, collection_edition;
  `);
}
