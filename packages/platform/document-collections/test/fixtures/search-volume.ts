import type { Client } from 'pg';

/** The documents of the large Library, each of two ranked pieces. */
export const LARGE = 2000;
/** The Libraries beside it, and the documents of each. */
const OTHERS = 200;
const OTHER_DOCUMENTS = 100;

export const LARGE_ID = '00000000-0000-4000-8000-0000000000aa';

/**
 * A Library of 2,000 documents of about 8,000 characters among 200 others of 100 short ones.
 * The words come from 8,000 made of three syllables, the early ones far more often; `the` stands
 * in every piece, `ember` in 1 of 100 and `quartz` in the last document alone. Triggers are off so
 * that the rows need no operations.
 */
export async function seedSearchVolume(admin: Client) {
  await admin.query(`
    SET session_replication_role = replica;

    CREATE TEMPORARY TABLE vocabulary AS
    SELECT
      n,
      (ARRAY['ka', 'ru', 'mi', 'to', 'se', 'na', 'lo', 'vi', 'da', 'po', 'fe', 'gu', 'hi', 'jo', 'ba', 'ne', 'zu', 'wa', 'ye', 'ri']) [1 + n % 20]
      || (ARRAY['ka', 'ru', 'mi', 'to', 'se', 'na', 'lo', 'vi', 'da', 'po', 'fe', 'gu', 'hi', 'jo', 'ba', 'ne', 'zu', 'wa', 'ye', 'ri']) [1 + (n / 20) % 20]
      || (ARRAY['ka', 'ru', 'mi', 'to', 'se', 'na', 'lo', 'vi', 'da', 'po', 'fe', 'gu', 'hi', 'jo', 'ba', 'ne', 'zu', 'wa', 'ye', 'ri']) [1 + (n / 400) % 20] AS word
    FROM
      generate_series(0, 7999) AS n;

    CREATE UNIQUE INDEX ON vocabulary (n);

    CREATE TEMPORARY TABLE seeded AS
    SELECT
      CASE
        WHEN number <= ${String(LARGE)} THEN '${LARGE_ID}'::uuid
        ELSE md5('collection ' || (number - ${String(LARGE)} - 1) / ${String(OTHER_DOCUMENTS)})::uuid
      END AS collection_id,
      gen_random_uuid() AS document_id,
      gen_random_uuid() AS text_id,
      number,
      CASE
        WHEN number <= ${String(LARGE)} THEN 2
        ELSE 1
      END AS pieces
    FROM
      generate_series(1, ${String(LARGE + OTHERS * OTHER_DOCUMENTS)}) AS number;

    SELECT
      setseed(0.5);

    CREATE TEMPORARY TABLE piece AS
    SELECT
      seeded.number,
      ordinal,
      'the ' || string_agg(vocabulary.word, ' ')
      || CASE
        WHEN seeded.number % 100 = 0 THEN ' ember'
        ELSE ''
      END
      || CASE
        WHEN seeded.number = ${String(LARGE)} AND ordinal = 1 THEN ' quartz'
        ELSE ''
      END || E'\\n' AS content
    FROM
      (
        SELECT
          number,
          ordinal,
          floor(power(random(), 3) * 8000)::int AS n
        FROM
          seeded
          CROSS JOIN LATERAL generate_series(0, pieces - 1) AS ordinal
          CROSS JOIN LATERAL generate_series(
            1,
            CASE
              WHEN pieces = 2 THEN 550
              ELSE 40
            END
          ) AS position
      ) AS drawn
      INNER JOIN vocabulary ON vocabulary.n = drawn.n
      INNER JOIN seeded ON seeded.number = drawn.number
    GROUP BY
      seeded.number,
      ordinal;

    CREATE TEMPORARY TABLE body AS
    SELECT
      number,
      string_agg(content, '' ORDER BY ordinal) AS text
    FROM
      piece
    GROUP BY
      number;

    INSERT INTO
      stored_text (
        id,
        scope_id,
        digest,
        byte_length,
        encoding,
        depth,
        chain_bytes,
        payload
      )
    SELECT
      text_id,
      collection_id,
      encode(sha256(convert_to(body.text, 'UTF8')), 'hex'),
      octet_length(body.text),
      'raw',
      0,
      octet_length(body.text),
      convert_to(body.text, 'UTF8')
    FROM
      seeded
      INNER JOIN body ON body.number = seeded.number;

    INSERT INTO
      collection_document_version (
        collection_id,
        document_id,
        from_edition,
        version_id,
        path,
        title,
        media_type,
        body_text_id
      )
    SELECT
      collection_id,
      document_id,
      1,
      gen_random_uuid(),
      'notes/' || number || '.md',
      'Note',
      'text/markdown',
      text_id
    FROM
      seeded;

    INSERT INTO
      collection_search_text (collection_id, text_id, text, utf8_bytes)
    SELECT
      collection_id,
      text_id,
      body.text,
      octet_length(body.text)
    FROM
      seeded
      INNER JOIN body ON body.number = seeded.number;

    INSERT INTO
      collection_search_chunk (
        collection_id,
        text_id,
        chunk_ordinal,
        start_cp,
        end_cp,
        tsv
      )
    SELECT
      collection_id,
      text_id,
      ordinal,
      coalesce(
        sum(length(content)) OVER (
          PARTITION BY
            seeded.number
          ORDER BY
            ordinal ROWS BETWEEN UNBOUNDED PRECEDING
            AND 1 PRECEDING
        ),
        0
      ),
      sum(length(content)) OVER (
        PARTITION BY
          seeded.number
        ORDER BY
          ordinal
      ),
      to_tsvector('simple', content)
    FROM
      seeded
      INNER JOIN piece ON piece.number = seeded.number;

    INSERT INTO
      collection_edition (collection_id, edition, title, operation_id)
    SELECT
      collection_id,
      1,
      'Library',
      gen_random_uuid()
    FROM
      seeded
    GROUP BY
      collection_id;

    INSERT INTO
      collection_indexed_edition (collection_id, edition, mode)
    SELECT DISTINCT
      collection_id,
      1,
      'eager'
    FROM
      seeded;

    SET session_replication_role = origin;

    ANALYZE stored_text, collection_document_version, collection_search_text, collection_search_chunk, collection_edition, collection_indexed_edition;
  `);
}
