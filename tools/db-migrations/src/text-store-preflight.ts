// Read-only reconciliation of the text store cutover (migration 0026), run by an operator before and
// after the cutover. Usage: TEXT_STORE_PREFLIGHT_URL=<connection url> text-store-preflight before|after
//
// Everything runs in one READ ONLY transaction, and the command refuses a session that is writable.
// It prints counts only: never text, digests, ids or the connection string.
//   before: the database is at 0025. Counts, as SELECTs, the rows on which 0026 would stop or abort.
//   after:  0026 is applied. Decodes and digest-checks every stored text through the store's reader.
import { sql } from 'drizzle-orm';
import {
  createDatabase,
  readDatabaseConfig,
  type Db,
  type Tx,
} from '@offscreen/db';
import { readTexts } from '@offscreen/text-versioning/store';

export type Mode = 'before' | 'after';
export interface Report {
  readonly lines: string[];
  readonly ok: boolean;
}

const BATCH = 500;
const NIL = '00000000-0000-0000-0000-000000000000';

const HAS_BASE = `EXISTS (SELECT 1 FROM collection_content b WHERE b.collection_id = c.collection_id AND b.digest = c.base_digest)`;

/**
 * Steps 3 and 5 copy every legacy text into stored_text, whose CHECK constraints (migration 0025) are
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

/** The same queries as the stop checks (steps 4 and 6) and assertion families (7a to 7f) of 0026. */
const BEFORE_CHECKS: readonly (readonly [string, string])[] = [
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

/** Every (scope, text id) the store holds or a reference names, in key order, after the given key. */
const nextIds = (
  scopeId: string,
  id: string,
) => sql`SELECT u.scope_id::text AS scope_id, u.id::text AS id,
    EXISTS (SELECT 1 FROM story WHERE story.id = u.scope_id) AS is_story
  FROM (
    SELECT scope_id, id FROM stored_text
    UNION SELECT story_id, text_id FROM story_passage
    UNION SELECT story_id, input_text_id FROM story_model_call
    UNION SELECT story_id, result_text_id FROM story_model_call WHERE result_text_id IS NOT NULL
    UNION SELECT story_id, result_text_id FROM story_tool_call WHERE result_text_id IS NOT NULL
    UNION SELECT story_id, text_id FROM story_workspace_revision WHERE text_id IS NOT NULL
    UNION SELECT collection_id, body_text_id FROM collection_document_version
    UNION SELECT collection_id, text_id FROM collection_search_text
  ) u
  WHERE (u.scope_id, u.id) > (${scopeId}::uuid, ${id}::uuid)
  ORDER BY u.scope_id, u.id LIMIT ${BATCH}`;

/** Refuses a session that is not a read only transaction. Exported so a test can show the refusal. */
export async function assertReadOnly(tx: Tx): Promise<void> {
  const result = await tx.execute<{ transaction_read_only: string }>(
    sql`SHOW transaction_read_only`,
  );
  if (result.rows[0]?.transaction_read_only !== 'on') {
    throw new Error('refusing to run: the transaction is not read only');
  }
}

async function exists(tx: Tx, table: string): Promise<boolean> {
  const result = await tx.execute<{ found: boolean }>(
    sql`SELECT to_regclass(${table}) IS NOT NULL AS found`,
  );
  return result.rows[0]?.found === true;
}

async function before(tx: Tx): Promise<Report> {
  if (
    !(await exists(tx, 'story_text')) ||
    !(await exists(tx, 'collection_content'))
  ) {
    return {
      ok: false,
      lines: ['refusing: the legacy tables are gone; use mode after'],
    };
  }
  const lines: string[] = [];
  let ok = true;
  for (const [name, query] of BEFORE_CHECKS) {
    const result = await tx.execute<{ n: string }>(sql.raw(query));
    const n = Number(result.rows[0]?.n ?? 0);
    ok &&= n === 0;
    lines.push(`${name}: ${String(n)}`);
  }
  return { ok, lines };
}

const STATES = ['present', 'erased', 'missing', 'corrupt'] as const;
type Tally = Record<(typeof STATES)[number], number>;
const emptyTally = (): Tally => ({
  present: 0,
  erased: 0,
  missing: 0,
  corrupt: 0,
});

interface IdRow extends Record<string, unknown> {
  scope_id: string;
  id: string;
  is_story: boolean;
}

/** Reads one page of ids scope by scope (the page is in scope order) and adds the states found. */
async function tallyPage(
  tx: Tx,
  rows: IdRow[],
  tallies: Record<'story' | 'collection', Tally>,
): Promise<void> {
  const byScope = new Map<string, IdRow[]>();
  for (const row of rows) {
    byScope.set(row.scope_id, [...(byScope.get(row.scope_id) ?? []), row]);
  }
  for (const [scope, members] of byScope) {
    const tally = tallies[members[0]?.is_story ? 'story' : 'collection'];
    for (const read of await readTexts(
      tx,
      scope,
      members.map((m) => m.id),
    )) {
      tally[read.state] += 1;
    }
  }
}

const describe = (tally: Tally) =>
  STATES.map((state) => `${state} ${String(tally[state])}`).join(', ');

async function after(tx: Tx): Promise<Report> {
  if (
    (await exists(tx, 'story_text')) ||
    (await exists(tx, 'collection_content'))
  ) {
    return {
      ok: false,
      lines: ['refusing: the legacy tables still exist; use mode before'],
    };
  }
  const tallies = { story: emptyTally(), collection: emptyTally() };
  let last: IdRow | undefined = { scope_id: NIL, id: NIL, is_story: false };
  while (last) {
    const page: { rows: IdRow[] } = await tx.execute<IdRow>(
      nextIds(last.scope_id, last.id),
    );
    await tallyPage(tx, page.rows, tallies);
    last = page.rows.at(-1);
  }
  const total = emptyTally();
  for (const state of STATES) {
    total[state] = tallies.story[state] + tallies.collection[state];
  }
  return {
    ok: total.corrupt === 0 && total.missing === 0,
    lines: [
      `story scopes: ${describe(tallies.story)}`,
      `collection scopes: ${describe(tallies.collection)}`,
      `total: ${describe(total)}`,
    ],
  };
}

/** Runs one mode inside a READ ONLY transaction. */
export function preflight(db: Db, mode: Mode): Promise<Report> {
  return db.transaction(
    async (tx) => {
      await assertReadOnly(tx);
      return mode === 'before' ? before(tx) : after(tx);
    },
    { accessMode: 'read only' },
  );
}

async function main(): Promise<number> {
  const mode = process.argv[2];
  const url = process.env.TEXT_STORE_PREFLIGHT_URL;
  if ((mode !== 'before' && mode !== 'after') || !url) {
    console.error(
      'usage: TEXT_STORE_PREFLIGHT_URL=<url> text-store-preflight before|after',
    );
    return 2;
  }
  const database = createDatabase(
    readDatabaseConfig({ DATABASE_URL: url, DB_POOL_MAX: '1' }),
    () => undefined,
  );
  try {
    const report = await preflight(database.db, mode);
    console.log(report.lines.join('\n'));
    console.log(report.ok ? 'result: ok' : 'result: NOT ok');
    return report.ok ? 0 : 1;
  } catch (error) {
    // The message of a connection error can carry the url; print the kind only.
    console.error(`failed: ${error instanceof Error ? error.name : 'error'}`);
    return 1;
  } finally {
    await database.close();
  }
}

if (require.main === module) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    () => {
      process.exitCode = 1;
    },
  );
}
