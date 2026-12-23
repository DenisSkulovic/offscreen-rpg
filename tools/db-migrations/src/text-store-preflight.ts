// Read-only reconciliation of the text store cutover (migration 0027), run by an operator before and
// after the cutover. Usage: TEXT_STORE_PREFLIGHT_URL=<connection url> text-store-preflight before|after
//
// Everything runs in one READ ONLY transaction, and the command refuses a session that is writable.
// It prints counts only: never text, digests, ids or the connection string.
//   before: the database is at 0026. Counts, as SELECTs, the rows on which 0027 would stop or abort.
//   after:  0027 is applied. Decodes and digest-checks every stored text through the store's reader.
import { sql } from 'drizzle-orm';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
  type Db,
  type Tx,
} from '@offscreen/db';
import { createTextStore } from '@offscreen/text-versioning/store';
import { BEFORE_CHECKS } from './text-store-preflight-checks';

export type Mode = 'before' | 'after';
export interface Report {
  readonly lines: string[];
  readonly ok: boolean;
}

const BATCH = 500;
const NIL = '00000000-0000-0000-0000-000000000000';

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
  const texts = createTextStore();
  const byScope = new Map<string, IdRow[]>();
  for (const row of rows) {
    byScope.set(row.scope_id, [...(byScope.get(row.scope_id) ?? []), row]);
  }
  for (const [scope, members] of byScope) {
    const tally = tallies[members[0]?.is_story ? 'story' : 'collection'];
    for (const read of await texts.readTexts(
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

const open = (url: string) =>
  createDatabase(
    readDatabaseConfig({ DATABASE_URL: url, DB_POOL_MAX: '1' }),
    () => undefined,
  );

/** The command: what it prints, by stream, and its exit code. */
export async function runPreflightCommand(
  mode: string | undefined,
  url: string | undefined,
  connect: (url: string) => Pick<Database, 'db' | 'close'> = open,
): Promise<{ code: number; stdout: readonly string[]; stderr: string }> {
  if ((mode !== 'before' && mode !== 'after') || !url) {
    return {
      code: 2,
      stdout: [],
      stderr:
        'usage: TEXT_STORE_PREFLIGHT_URL=<url> text-store-preflight before|after',
    };
  }
  const database = connect(url);
  try {
    const report = await preflight(database.db, mode);
    return {
      code: report.ok ? 0 : 1,
      stdout: [...report.lines, report.ok ? 'result: ok' : 'result: NOT ok'],
      stderr: '',
    };
  } catch (error) {
    // The message of a connection error can carry the url; print the kind only.
    return {
      code: 1,
      stdout: [],
      stderr: `failed: ${error instanceof Error ? error.name : 'error'}`,
    };
  } finally {
    await database.close();
  }
}

if (require.main === module) {
  runPreflightCommand(
    process.argv[2],
    process.env.TEXT_STORE_PREFLIGHT_URL,
  ).then(
    ({ code, stdout, stderr }) => {
      if (stdout.length > 0) {
        console.log(stdout.join('\n'));
      }
      if (stderr !== '') {
        console.error(stderr);
      }
      process.exitCode = code;
    },
    () => {
      process.exitCode = 1;
    },
  );
}
