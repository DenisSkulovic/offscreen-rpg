// The SQL of the preflight's before mode: counts of legacy rows on which migration 0027 would stop or abort.

const HAS_BASE = `EXISTS (SELECT 1 FROM collection_content b WHERE b.collection_id = c.collection_id AND b.digest = c.base_digest)`;

/**
 * Steps 3 and 5 copy every legacy text into stored_text, whose CHECK constraints (migration 0026) are
 * stricter than the legacy tables'. One count per constraint over both tables; a copied erased story text keeps
 * only its digest, length, encoding, depth and chain bytes, and a collection text is always live.
 * A collection text's base is the row of its base_digest in the same collection.
 */
const COPY_CHECKS: readonly (readonly [string, string, string])[] = [
  [
    'stored_text_digest_check',
    `digest !~ '^[0-9a-f]{64}$'`,
    `c.digest !~ '^[0-9a-f]{64}$'`,
  ],
  [
    'stored_text_byte_length_check',
    'NOT (byte_length BETWEEN 0 AND 8388608)',
    'NOT (c.byte_length BETWEEN 0 AND 8388608)',
  ],
  [
    'stored_text_encoding_check',
    `encoding NOT IN ('raw', 'zstd', 'zstd-delta')`,
    `c.encoding NOT IN ('raw', 'zstd', 'zstd-delta')`,
  ],
  [
    'stored_text_depth_check',
    'NOT (depth BETWEEN 0 AND 32)',
    'NOT (c.depth BETWEEN 0 AND 32)',
  ],
  ['stored_text_chain_bytes_check', 'chain_bytes < 0', 'c.chain_bytes < 0'],
  [
    'stored_text_erased_payload_check',
    'erased_at IS NULL AND payload IS NULL',
    'c.payload IS NULL',
  ],
  [
    'stored_text_delta_base_check',
    `erased_at IS NULL AND (encoding = 'zstd-delta') <> (base_id IS NOT NULL)`,
    `(c.encoding = 'zstd-delta') <> ${HAS_BASE}`,
  ],
  [
    'stored_text_root_depth_check',
    'erased_at IS NULL AND base_id IS NULL AND depth <> 0',
    `NOT ${HAS_BASE} AND c.depth <> 0`,
  ],
];

const copyChecks = COPY_CHECKS.map(
  ([name, story, collection]) =>
    [
      `step 3/5: would violate stored_text check ${name}`,
      `SELECT (SELECT count(*) FROM story_text WHERE ${story})
         + (SELECT count(*) FROM collection_content c WHERE ${collection}) AS n`,
    ] as const,
);

/** The same queries as the stop checks (steps 4 and 6) and assertion families (7a to 7f) of 0027. */
export const BEFORE_CHECKS: readonly (readonly [string, string])[] = [
  ...copyChecks,
  // Step 4 stops.
  [
    'step4 stories with both erased and live texts',
    `SELECT count(*) AS n FROM (SELECT story_id FROM story_text GROUP BY story_id
       HAVING bool_or(erased_at IS NOT NULL) AND bool_or(erased_at IS NULL)) m`,
  ],
  [
    'step4 stories with cancellation evidence and a live text',
    `SELECT count(*) AS n FROM (SELECT DISTINCT s.story_id FROM story_attempt a JOIN story_step s ON s.id = a.step_id
         WHERE a.cancel_requested_at IS NOT NULL) e
       WHERE EXISTS (SELECT 1 FROM story_text t WHERE t.story_id = e.story_id AND t.erased_at IS NULL)`,
  ],
  // Step 6 stops: a row whose story the backfill down the chain cannot find.
  [
    'step6 attempts with no story',
    `SELECT count(*) AS n FROM story_attempt a WHERE NOT EXISTS (SELECT 1 FROM story_step s WHERE s.id = a.step_id)`,
  ],
  ...(
    ['story_model_call', 'story_tool_call', 'story_workspace_revision'] as const
  ).map(
    (table) =>
      [
        `step6 ${table.replaceAll('_', ' ')} rows with no story`,
        `SELECT count(*) AS n FROM ${table} c WHERE NOT EXISTS (
           SELECT 1 FROM story_attempt a JOIN story_step s ON s.id = a.step_id WHERE a.id = c.attempt_id)`,
      ] as const,
  ),
  [
    'step6 workspace revisions naming a step of another story',
    `SELECT count(*) AS n FROM story_workspace_revision r JOIN story_step s ON s.id = r.step_id
       JOIN story_attempt a ON a.id = r.attempt_id JOIN story_step sa ON sa.id = a.step_id
       WHERE s.story_id <> sa.story_id`,
  ],
  // 7a: a base that is not in its own scope cannot be copied faithfully.
  [
    '7a story texts whose base is not a text of the same story',
    `SELECT count(*) AS n FROM story_text o WHERE o.erased_at IS NULL AND o.base_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM story_text b WHERE b.id = o.base_id AND b.story_id = o.story_id)`,
  ],
  [
    '7a collection texts whose base is not a text of the same collection',
    `SELECT count(*) AS n FROM collection_content o WHERE o.base_digest IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM collection_content b WHERE b.collection_id = o.collection_id AND b.digest = o.base_digest)`,
  ],
  // 7b to 7d: references with no text behind them.
  [
    '7b document versions whose body has no content row',
    `SELECT count(*) AS n FROM collection_document_version v WHERE NOT EXISTS (
       SELECT 1 FROM collection_content c WHERE c.collection_id = v.collection_id AND c.digest = v.body_sha256)`,
  ],
  [
    '7c search texts with no content row',
    `SELECT count(*) AS n FROM collection_search_text t WHERE NOT EXISTS (
       SELECT 1 FROM collection_content c WHERE c.collection_id = t.collection_id AND c.digest = t.digest)`,
  ],
  [
    '7c search chunks with no content row',
    `SELECT count(*) AS n FROM collection_search_chunk k WHERE NOT EXISTS (
       SELECT 1 FROM collection_content c WHERE c.collection_id = k.collection_id AND c.digest = k.digest)`,
  ],
  [
    '7d story play references naming no text',
    `SELECT (
         (SELECT count(*) FROM story_passage r WHERE NOT EXISTS (SELECT 1 FROM story_text s WHERE s.id = r.text_id))
       + (SELECT count(*) FROM story_model_call r WHERE NOT EXISTS (SELECT 1 FROM story_text s WHERE s.id = r.input_text_id))
       + (SELECT count(*) FROM story_model_call r WHERE r.result_text_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM story_text s WHERE s.id = r.result_text_id))
       + (SELECT count(*) FROM story_tool_call r WHERE r.result_text_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM story_text s WHERE s.id = r.result_text_id))
       + (SELECT count(*) FROM story_workspace_revision r WHERE r.text_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM story_text s WHERE s.id = r.text_id))
       ) AS n`,
  ],
  // 7e (a live text in an erased scope) is the two step 4 stops. 7f: a text of another story.
  [
    '7f story play references naming a text of another story',
    `SELECT (
         (SELECT count(*) FROM story_passage r JOIN story_text s ON s.id = r.text_id WHERE s.story_id <> r.story_id)
       + (SELECT count(*) FROM story_model_call r JOIN story_attempt a ON a.id = r.attempt_id JOIN story_step p ON p.id = a.step_id
            JOIN story_text s ON s.id = r.input_text_id WHERE s.story_id <> p.story_id)
       + (SELECT count(*) FROM story_model_call r JOIN story_attempt a ON a.id = r.attempt_id JOIN story_step p ON p.id = a.step_id
            JOIN story_text s ON s.id = r.result_text_id WHERE s.story_id <> p.story_id)
       + (SELECT count(*) FROM story_tool_call r JOIN story_attempt a ON a.id = r.attempt_id JOIN story_step p ON p.id = a.step_id
            JOIN story_text s ON s.id = r.result_text_id WHERE s.story_id <> p.story_id)
       + (SELECT count(*) FROM story_workspace_revision r JOIN story_attempt a ON a.id = r.attempt_id JOIN story_step p ON p.id = a.step_id
            JOIN story_text s ON s.id = r.text_id WHERE s.story_id <> p.story_id)
       ) AS n`,
  ],
];
