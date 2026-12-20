// Specification test of migration 0026 (the text store cutover) on a real PostgreSQL.
//
// DB_TEST_ADMIN_URL names a loopback superuser of a throwaway instance, never a real one. The suite
// creates the `game_migrate` and `game_runtime` roles the history expects (refusing to adopt existing
// ones), builds the schema of migration 0025 from a copy of the history without 0026, seeds old-format
// data with real codec frames, and keeps that database as a template. Every case clones the template,
// applies the real 0026 (or a deliberately broken copy of it) through the production migrator, and drops
// what it created. Legacy data is written as a superuser with triggers and foreign keys off
// (session_replication_role = replica), because legacy rows that violate the old keys are exactly what the
// stop cases and assertion families have to meet. Serial use only. Not part of the provider-free default run.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createDatabase, readDatabaseConfig, type Db } from '@offscreen/db';
import { applyMigrations } from '@offscreen/db/migrate';
import { digestOf, encodeDelta, encodeFull } from '@offscreen/text-versioning';
import { eraseScope, readTexts } from '@offscreen/text-versioning/store';

const HISTORY = path.resolve(
  __dirname,
  '../../../../packages/foundation/db/migrations',
);
const ROLES = ['game_migrate', 'game_runtime'];
const ORDINARY =
  'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
const MIGRATION = '0026_text_store_cutover.sql';
const SEPARATOR = '--> statement-breakpoint';
const NEW_ONLY = [
  'collection_document_version_collection_id_body_text_id_fkey',
  'story_attempt_story_id_step_id_fkey',
  'story_model_call_story_id_input_text_id_fkey',
  'story_passage_story_id_text_id_fkey',
  'story_workspace_revision_story_id_text_id_fkey',
];

// ---------------------------------------------------------------------------------------------
// Database plumbing
// ---------------------------------------------------------------------------------------------

function at(base: URL, user: string, password: string, database: string) {
  const url = new URL(base);
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
}

async function withClient<T>(
  url: string,
  work: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

async function run(url: string, statements: readonly string[]) {
  await withClient(url, async (client) => {
    for (const statement of statements) {
      await client.query(statement);
    }
  });
}

type Row = Record<string, unknown>;

function must<T>(value: T | undefined): T {
  assert.ok(value !== undefined);
  return value;
}

async function insert(client: pg.Client, table: string, row: Row) {
  const columns = Object.keys(row);
  const marks = columns.map((_, index) => `$${String(index + 1)}`);
  await client.query(
    `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(', ')}) VALUES (${marks.join(', ')})`,
    Object.values(row),
  );
}

async function scalar(url: string, text: string): Promise<string> {
  return withClient(url, async (client) => {
    const result = await client.query<{ v: string }>(text);
    return result.rows[0]?.v ?? '';
  });
}

const admin = process.env.DB_TEST_ADMIN_URL;
const adminBase = new URL(admin ?? 'postgres://invalid');
const suffix = randomBytes(4).toString('hex');
const password = randomBytes(12).toString('hex');
const baseDatabase = `tpc_base_${suffix}`;
const createdDatabases: string[] = [];
const createdRoles: string[] = [];
const scratch = mkdtempSync(path.join(tmpdir(), 'tp-cutover-'));

interface Clone {
  readonly database: string;
  readonly migratorUrl: string;
  readonly runtimeUrl: string;
  readonly superUrl: string;
}

async function clone(name: string): Promise<Clone> {
  assert.ok(admin);
  const database = `tpc_${name.replaceAll('-', '_')}_${suffix}`;
  await run(admin, [
    `CREATE DATABASE ${database} TEMPLATE ${baseDatabase}`,
    `GRANT CONNECT, CREATE ON DATABASE ${database} TO game_migrate`,
    `GRANT CONNECT ON DATABASE ${database} TO game_runtime`,
  ]);
  createdDatabases.push(database);
  return {
    database,
    migratorUrl: at(adminBase, 'game_migrate', password, database),
    runtimeUrl: at(adminBase, 'game_runtime', password, database),
    superUrl: at(
      adminBase,
      adminBase.username,
      decodeURIComponent(adminBase.password),
      database,
    ),
  };
}

/** Writes legacy data as an operator or a past fault could: no triggers, no foreign keys. */
async function legacy(
  target: Clone,
  work: (client: pg.Client) => Promise<void>,
) {
  await withClient(target.superUrl, async (client) => {
    await client.query('SET session_replication_role = replica');
    await work(client);
  });
}

/** A copy of the history in a scratch folder, optionally without 0026 and with 0026 rewritten. */
function historyCopy(
  name: string,
  options: { without0026?: boolean; patch?: (sql: string) => string },
): string {
  const folder = path.join(scratch, name);
  mkdirSync(path.join(folder, 'meta'), { recursive: true });
  for (const file of readdirSync(HISTORY).filter((f) => f.endsWith('.sql'))) {
    if (file === MIGRATION && options.without0026) {
      continue;
    }
    const source = readFileSync(path.join(HISTORY, file), 'utf8');
    writeFileSync(
      path.join(folder, file),
      file === MIGRATION && options.patch ? options.patch(source) : source,
    );
  }
  const journal: unknown = JSON.parse(
    readFileSync(path.join(HISTORY, 'meta', '_journal.json'), 'utf8'),
  );
  assert.ok(
    typeof journal === 'object' &&
      journal !== null &&
      'entries' in journal &&
      Array.isArray(journal.entries),
  );
  const entries: unknown[] = journal.entries;
  const kept: unknown[] = entries.filter(
    (entry: unknown) =>
      !(
        options.without0026 &&
        typeof entry === 'object' &&
        entry !== null &&
        'tag' in entry &&
        entry.tag === MIGRATION.slice(0, -4)
      ),
  );
  writeFileSync(
    path.join(folder, 'meta', '_journal.json'),
    JSON.stringify({ ...journal, entries: kept }),
  );
  return folder;
}

/** The real 0026 with one exact snippet replaced; a drifted snippet fails the test, not silently passes. */
function broken(name: string, snippet: string, replacement: string): string {
  return historyCopy(name, {
    patch: (sql) => {
      assert.ok(sql.includes(snippet), `0026 no longer contains: ${snippet}`);
      return sql.replace(snippet, () => replacement);
    },
  });
}

function migrate(target: Clone, folder: string) {
  return applyMigrations(
    {
      connectionString: target.migratorUrl,
      expectedDatabase: target.database,
      expectedRole: 'game_migrate',
    },
    folder,
  );
}

function messages(error: unknown): string {
  const out: string[] = [];
  for (let e = error; e instanceof Error; e = e.cause) {
    out.push(e.message);
  }
  return out.join(' | ');
}

// ---------------------------------------------------------------------------------------------
// Legacy data with real codec frames
// ---------------------------------------------------------------------------------------------

interface Frame {
  readonly text: string;
  readonly digest: string;
  readonly byteLength: number;
  readonly encoding: string;
  readonly payload: Buffer;
  readonly depth: number;
  readonly chainBytes: number;
  readonly base?: Frame;
}

async function rootFrame(text: string): Promise<Frame> {
  const frame = await encodeFull(text);
  return {
    text,
    digest: digestOf(text),
    byteLength: Buffer.byteLength(text),
    encoding: frame.encoding,
    payload: frame.payload,
    depth: 0,
    chainBytes: 0,
  };
}

async function deltaFrame(text: string, base: Frame): Promise<Frame> {
  const frame = await encodeDelta(text, base.text);
  return {
    text,
    digest: digestOf(text),
    byteLength: Buffer.byteLength(text),
    encoding: frame.encoding,
    payload: frame.payload,
    depth: base.depth + 1,
    chainBytes: base.chainBytes + frame.payload.length,
    base,
  };
}

/** A root and 32 deltas, each against the one before: depth 0 to 32. */
async function chain(seed: string): Promise<Frame[]> {
  const frames = [await rootFrame(`${seed} root\n`.repeat(40))];
  let text = frames[0]?.text ?? '';
  for (let level = 1; level <= 32; level += 1) {
    text += `${seed} edit ${String(level)}\n`;
    const base = frames.at(-1);
    assert.ok(base);
    frames.push(await deltaFrame(text, base));
  }
  return frames;
}

interface StoryText {
  readonly id: string;
  readonly frame: Frame;
  readonly createdAt: string;
  readonly erasedAt: string | null;
}

interface Story {
  readonly id: string;
  readonly texts: StoryText[];
  readonly step: string;
  readonly attempt: string;
}

interface Content {
  readonly collection: string;
  readonly frame: Frame;
}

interface Seed {
  readonly s1: Story;
  readonly s2: Story;
  readonly erasedWithTexts: Story;
  readonly erasedByCancel: Story;
  readonly erasedByBoth: Story;
  readonly erasedAt: ReadonlyMap<string, string>;
  readonly c1: string;
  readonly c2: string;
  readonly contents: Content[];
  readonly versions: { collection: string; document: string; digest: string }[];
}

const when = (day: number) =>
  `2026-0${String(day)}-0${String(day)}T01:02:03.456789Z`;

async function insertStory(client: pg.Client, story: string) {
  await insert(client, 'story', {
    id: story,
    title: 'Story',
    lifecycle: 'active',
    managed_collection_id: randomUUID(),
    current_configuration_revision: 1,
  });
}

async function insertStep(
  client: pg.Client,
  story: string,
  options: { cancelledAt?: string } = {},
) {
  const step = randomUUID();
  const attempt = randomUUID();
  await insert(client, 'story_step', {
    id: step,
    story_id: story,
    base: 0,
    kind: 'opening',
    configuration_revision: 1,
    capture: '{}',
  });
  await insert(client, 'story_attempt', {
    id: attempt,
    step_id: step,
    number: 1,
    state: 'running',
    actor_id: 'actor',
    operation_id: randomUUID(),
    cap_microusd: 1000,
    start_deadline: when(1),
    cancel_requested_at: options.cancelledAt ?? null,
  });
  return { step, attempt };
}

async function insertText(
  client: pg.Client,
  story: string,
  frame: Frame,
  idOf: Map<Frame, string>,
  options: { erasedAt?: string; createdAt: string },
): Promise<StoryText> {
  const id = randomUUID();
  idOf.set(frame, id);
  const erased = options.erasedAt ?? null;
  await insert(client, 'story_text', {
    id,
    story_id: story,
    digest: frame.digest,
    byte_length: frame.byteLength,
    encoding: frame.encoding,
    base_id: erased === null && frame.base ? idOf.get(frame.base) : null,
    depth: frame.depth,
    chain_bytes: frame.chainBytes,
    payload: erased === null ? frame.payload : null,
    erased_at: erased,
    created_at: options.createdAt,
  });
  return { id, frame, createdAt: options.createdAt, erasedAt: erased };
}

async function insertContent(
  client: pg.Client,
  collection: string,
  frame: Frame,
) {
  await insert(client, 'collection_content', {
    collection_id: collection,
    digest: frame.digest,
    encoding: frame.encoding,
    base_digest: frame.base?.digest ?? null,
    depth: frame.depth,
    chain_bytes: frame.chainBytes,
    byte_length: frame.byteLength,
    payload: frame.payload,
  });
}

async function insertSearch(
  client: pg.Client,
  collection: string,
  frame: Frame,
) {
  await insert(client, 'collection_search_text', {
    collection_id: collection,
    digest: frame.digest,
    text: frame.text,
    utf8_bytes: frame.byteLength,
  });
  for (const [ordinal, start] of [0, 10].entries()) {
    await client.query(
      `INSERT INTO collection_search_chunk (collection_id, digest, chunk_ordinal, start_cp, end_cp, tsv)
       VALUES ($1, $2, $3, $4, $5, to_tsvector('simple', $6))`,
      [collection, frame.digest, ordinal, start, start + 10, frame.text],
    );
  }
}

async function seedLegacy(client: pg.Client): Promise<Seed> {
  await client.query('SET session_replication_role = replica');
  const ids = new Map<Frame, string>();

  // A live story: every codec path, a 32-deep chain, an empty text, and every Story Play reference.
  const s1 = randomUUID();
  await insertStory(client, s1);
  const s1Steps = await insertStep(client, s1);
  const raw = await rootFrame('x');
  const zstd = await rootFrame('The quick brown fox.\n'.repeat(200));
  const delta = await deltaFrame(`${zstd.text}and one more line\n`, zstd);
  const empty = await rootFrame('');
  const levels = await chain('story');
  const s1Texts: StoryText[] = [];
  let day = 1;
  for (const frame of [raw, zstd, delta, empty, ...levels]) {
    day = (day % 9) + 1;
    s1Texts.push(
      await insertText(client, s1, frame, ids, { createdAt: when(day) }),
    );
  }
  const idFor = (frame: Frame) => {
    const found = s1Texts.find((t) => t.frame === frame);
    assert.ok(found);
    return found.id;
  };
  await insert(client, 'story_passage', {
    story_id: s1,
    number: 1,
    title: 'One',
    text_id: idFor(zstd),
    options: '[]',
    provenance: 'generated',
    settings: '{}',
    at_hand: '[]',
    step_id: s1Steps.step,
  });
  await insert(client, 'story_passage', {
    story_id: s1,
    number: 2,
    title: 'Two',
    text_id: idFor(delta),
    options: '[]',
    provenance: 'authored',
    settings: '{}',
    at_hand: '[]',
  });
  await insert(client, 'story_model_call', {
    id: randomUUID(),
    attempt_id: s1Steps.attempt,
    ordinal: 1,
    deadline: when(2),
    input_text_id: idFor(raw),
    reservation_key: 'r',
    state: 'done',
    result_text_id: idFor(must(levels[32])),
  });
  await insert(client, 'story_model_call', {
    id: randomUUID(),
    attempt_id: s1Steps.attempt,
    ordinal: 2,
    deadline: when(2),
    input_text_id: idFor(empty),
    reservation_key: 'r2',
    state: 'pending',
  });
  await insert(client, 'story_tool_call', {
    attempt_id: s1Steps.attempt,
    effect_key: 'tool-1',
    tool: 'write',
    input_digest: raw.digest,
    state: 'applied',
    result_text_id: idFor(empty),
  });
  await insert(client, 'story_workspace_revision', {
    step_id: s1Steps.step,
    path: 'notes.md',
    revision: 1,
    text_id: idFor(must(levels[0])),
    deleted: false,
    attempt_id: s1Steps.attempt,
    tool_call_key: 'tool-1',
  });
  await insert(client, 'story_workspace_revision', {
    step_id: s1Steps.step,
    path: 'notes.md',
    revision: 2,
    text_id: null,
    deleted: true,
    attempt_id: s1Steps.attempt,
    tool_call_key: 'tool-1',
  });

  // A second live story, small.
  const s2 = randomUUID();
  await insertStory(client, s2);
  const s2Steps = await insertStep(client, s2);
  const s2Text = await insertText(
    client,
    s2,
    await rootFrame('another story'),
    ids,
    { createdAt: when(3) },
  );
  await insert(client, 'story_passage', {
    story_id: s2,
    number: 1,
    title: 'One',
    text_id: s2Text.id,
    options: '[]',
    provenance: 'generated',
    settings: '{}',
    at_hand: '[]',
    step_id: s2Steps.step,
  });

  // Erased stories: tombstones only; cancellation evidence only (erased while the opening attempt ran,
  // before any text); and both, with the cancellation earlier than the tombstones.
  const tombstones = async (story: string, at: string) => {
    const frames = [
      await rootFrame('erased root text\n'.repeat(30)),
      await rootFrame('b'),
    ];
    const first = must(frames[0]);
    frames.push(
      await deltaFrame(`${first.text}more\n`, first),
      await rootFrame(''),
    );
    const texts: StoryText[] = [];
    for (const frame of frames) {
      texts.push(
        await insertText(client, story, frame, ids, {
          erasedAt: at,
          createdAt: when(4),
        }),
      );
    }
    return texts;
  };
  const erasedWithTexts = randomUUID();
  await insertStory(client, erasedWithTexts);
  const e1Steps = await insertStep(client, erasedWithTexts);
  const e1Texts = await tombstones(erasedWithTexts, when(5));
  await insert(client, 'story_passage', {
    story_id: erasedWithTexts,
    number: 1,
    title: 'One',
    text_id: e1Texts[0]?.id,
    options: '[]',
    provenance: 'generated',
    settings: '{}',
    at_hand: '[]',
    step_id: e1Steps.step,
  });

  const erasedByCancel = randomUUID();
  await insertStory(client, erasedByCancel);
  const e2Steps = await insertStep(client, erasedByCancel, {
    cancelledAt: when(6),
  });

  const erasedByBoth = randomUUID();
  await insertStory(client, erasedByBoth);
  const e3Steps = await insertStep(client, erasedByBoth, {
    cancelledAt: when(7),
  });
  const e3Texts = await tombstones(erasedByBoth, when(8));

  // Collections: bodies shared by several versions, a delta, an empty body, a 32-deep chain, searchable
  // texts with chunks, and the same body in two collections.
  const c1 = randomUUID();
  const c2 = randomUUID();
  const contents: Content[] = [];
  const b1 = await rootFrame('Shared body text.\n'.repeat(100));
  const b2 = await deltaFrame(`${b1.text}An edit.\n`, b1);
  const b0 = await rootFrame('');
  const b3 = await rootFrame('y');
  for (const frame of [b0, b1, b2, b3]) {
    await insertContent(client, c1, frame);
    contents.push({ collection: c1, frame });
  }
  const c2Frames = [b1, ...(await chain('collection'))];
  for (const frame of c2Frames) {
    await insertContent(client, c2, frame);
    contents.push({ collection: c2, frame });
  }
  const versions = [
    { collection: c1, document: randomUUID(), digest: b1.digest },
    { collection: c1, document: randomUUID(), digest: b1.digest },
    { collection: c1, document: randomUUID(), digest: b2.digest },
    { collection: c1, document: randomUUID(), digest: b0.digest },
    { collection: c2, document: randomUUID(), digest: b1.digest },
    {
      collection: c2,
      document: randomUUID(),
      digest: c2Frames.at(-1)?.digest ?? '',
    },
  ];
  for (const version of versions) {
    await insert(client, 'collection_document_version', {
      collection_id: version.collection,
      document_id: version.document,
      from_edition: 1,
      to_edition: null,
      version_id: randomUUID(),
      path: `${version.document}.md`,
      title: 'Doc',
      media_type: 'text/markdown',
      body_sha256: version.digest,
    });
  }
  await insertSearch(client, c1, b1);
  await insertSearch(client, c1, b2);
  await insertSearch(client, c2, b1);

  const asStory = (
    id: string,
    texts: StoryText[],
    steps: { step: string; attempt: string },
  ): Story => ({ id, texts, step: steps.step, attempt: steps.attempt });
  return {
    s1: asStory(s1, s1Texts, s1Steps),
    s2: asStory(s2, [s2Text], s2Steps),
    erasedWithTexts: asStory(erasedWithTexts, e1Texts, e1Steps),
    erasedByCancel: asStory(erasedByCancel, [], e2Steps),
    erasedByBoth: asStory(erasedByBoth, e3Texts, e3Steps),
    erasedAt: new Map([
      [erasedWithTexts, when(5)],
      [erasedByCancel, when(6)],
      [erasedByBoth, when(7)],
    ]),
    c1,
    c2,
    contents,
    versions,
  };
}

// ---------------------------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------------------------

let seed: Seed;

before(async () => {
  assert.ok(admin, 'DB_TEST_ADMIN_URL is required (disposable instance only)');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(adminBase.hostname));
  const taken = await withClient(admin, (client) =>
    client.query('SELECT 1 FROM pg_roles WHERE rolname = ANY($1)', [ROLES]),
  );
  assert.equal(taken.rowCount, 0, `refusing preexisting ${ROLES.join(', ')}`);
  for (const role of ROLES) {
    await run(admin, [
      `CREATE ROLE ${role} ${ORDINARY} PASSWORD '${password}'`,
    ]);
    createdRoles.push(role);
  }
  await run(admin, [`CREATE DATABASE ${baseDatabase}`]);
  createdDatabases.push(baseDatabase);
  await run(admin, [
    `REVOKE CONNECT, TEMPORARY ON DATABASE ${baseDatabase} FROM PUBLIC`,
    `GRANT CONNECT, CREATE ON DATABASE ${baseDatabase} TO game_migrate`,
    `GRANT CONNECT ON DATABASE ${baseDatabase} TO game_runtime`,
  ]);
  const superUrl = at(
    adminBase,
    adminBase.username,
    decodeURIComponent(adminBase.password),
    baseDatabase,
  );
  await run(superUrl, [
    'REVOKE CREATE ON SCHEMA public FROM PUBLIC',
    'ALTER SCHEMA public OWNER TO game_migrate',
    'GRANT USAGE ON SCHEMA public TO game_runtime',
    'ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO game_runtime',
    'ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO game_runtime',
  ]);
  // The "before" state: the real history up to and including 0025.
  await applyMigrations(
    {
      connectionString: at(adminBase, 'game_migrate', password, baseDatabase),
      expectedDatabase: baseDatabase,
      expectedRole: 'game_migrate',
    },
    historyCopy('before', { without0026: true }),
  );
  seed = await withClient(superUrl, seedLegacy);
});

after(async () => {
  if (admin) {
    for (const database of createdDatabases) {
      await run(admin, [`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`]);
    }
    for (const role of createdRoles.reverse()) {
      await run(admin, [`DROP ROLE IF EXISTS ${role}`]);
    }
  }
  rmSync(scratch, { recursive: true, force: true });
});

// ----- the migration on legacy data ---------------------------------------------------------

interface Migrated {
  readonly target: Clone;
  readonly db: Db;
  readonly close: () => Promise<void>;
  readonly createdAt: Map<string, string>;
}
let migrated: Migrated;

test('0026 migrates legacy data: every text reads back exactly, in its own scope', async () => {
  const target = await clone('main');
  const createdAt = new Map<string, string>();
  await withClient(target.superUrl, async (client) => {
    const rows = await client.query<{ id: string; created_at: string }>(
      'SELECT id, created_at::text FROM story_text',
    );
    for (const row of rows.rows) {
      createdAt.set(row.id, row.created_at);
    }
  });
  await migrate(target, HISTORY);
  const opened = createDatabase(
    readDatabaseConfig({ DATABASE_URL: target.runtimeUrl, DB_POOL_MAX: '4' }),
    () => undefined,
  );
  migrated = { target, db: opened.db, close: () => opened.close(), createdAt };

  const stories = [seed.s1, seed.s2, seed.erasedWithTexts, seed.erasedByBoth];
  for (const story of stories) {
    const reads = await readTexts(
      opened.db,
      story.id,
      story.texts.map((t) => t.id),
    );
    for (const [index, read] of reads.entries()) {
      const source = story.texts[index];
      assert.ok(source);
      assert.equal(read.id, source.id, 'the same id');
      if (source.erasedAt === null) {
        assert.equal(read.state, 'present', source.id);
        assert.equal(read.text, source.frame.text);
        assert.equal(digestOf(read.text ?? ''), source.frame.digest);
      } else {
        assert.equal(read.state, 'erased', source.id);
      }
    }
    // The text is not readable under another scope.
    const wrong = await readTexts(opened.db, seed.c1, [
      story.texts[0]?.id ?? '',
    ]);
    assert.equal(wrong[0]?.state, 'missing');
  }

  // Each collection body, by digest within its collection scope.
  const rows = await scalarRows(
    target.superUrl,
    'SELECT scope_id, id, digest, base_id IS NOT NULL AS delta FROM stored_text WHERE scope_id = ANY($1)',
    [[seed.c1, seed.c2]],
  );
  assert.equal(rows.length, seed.contents.length);
  for (const content of seed.contents) {
    const row = rows.find(
      (r) =>
        r.scope_id === content.collection && r.digest === content.frame.digest,
    );
    assert.ok(row, 'every collection body has a text');
    const [read] = await readTexts(opened.db, content.collection, [
      String(row.id),
    ]);
    assert.equal(read?.state, 'present');
    assert.equal(read.text, content.frame.text);
    assert.equal(row.delta, content.frame.base !== undefined);
  }

  // Text ids of story_text kept their created_at, to the microsecond.
  const after = await scalarRows(
    target.superUrl,
    'SELECT id, created_at::text AS created_at FROM stored_text WHERE id = ANY($1)',
    [[...createdAt.keys()]],
  );
  assert.equal(after.length, createdAt.size);
  for (const row of after) {
    assert.equal(row.created_at, createdAt.get(String(row.id)));
  }
});

async function scalarRows(url: string, text: string, params: unknown[] = []) {
  return withClient(
    url,
    async (client) => (await client.query<Row>(text, params)).rows,
  );
}

test('0026 keeps every reference resolvable in its own scope, under composite keys', async () => {
  const url = migrated.target.superUrl;
  const unresolved = await scalar(
    url,
    `SELECT (
       (SELECT count(*) FROM story_passage r LEFT JOIN stored_text t ON t.scope_id = r.story_id AND t.id = r.text_id WHERE t.id IS NULL)
     + (SELECT count(*) FROM story_model_call r LEFT JOIN stored_text t ON t.scope_id = r.story_id AND t.id = r.input_text_id WHERE t.id IS NULL)
     + (SELECT count(*) FROM story_model_call r WHERE r.result_text_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stored_text t WHERE t.scope_id = r.story_id AND t.id = r.result_text_id))
     + (SELECT count(*) FROM story_tool_call r WHERE r.result_text_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stored_text t WHERE t.scope_id = r.story_id AND t.id = r.result_text_id))
     + (SELECT count(*) FROM story_workspace_revision r WHERE r.text_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stored_text t WHERE t.scope_id = r.story_id AND t.id = r.text_id))
     + (SELECT count(*) FROM collection_document_version r LEFT JOIN stored_text t ON t.scope_id = r.collection_id AND t.id = r.body_text_id WHERE t.id IS NULL)
     + (SELECT count(*) FROM story_attempt a LEFT JOIN story_step s ON s.story_id = a.story_id AND s.id = a.step_id WHERE s.id IS NULL)
     )::text AS v`,
  );
  assert.equal(unresolved, '0');
  const keys = await scalarRows(
    url,
    `SELECT conname, convalidated FROM pg_constraint WHERE conname = ANY($1) AND contype = 'f'`,
    [NEW_ONLY],
  );
  assert.equal(
    keys.length,
    NEW_ONLY.length,
    'the composite foreign keys exist',
  );
  assert.ok(keys.every((k) => k.convalidated === true));
  const dropped = await scalar(
    url,
    `SELECT count(*)::text AS v FROM pg_constraint WHERE conname IN
       ('story_attempt_step_id_fkey', 'story_model_call_input_text_id_fkey', 'story_passage_text_id_fkey', 'collection_document_version_body_sha256_fkey')`,
  );
  assert.equal(dropped, '0', 'the single-column keys are gone');
  // A Story Play row of another story cannot name this story's text.
  await assert.rejects(
    withClient(url, (client) =>
      client.query(
        `UPDATE story_passage SET text_id = $1 WHERE story_id = $2 AND number = 1`,
        [seed.s2.texts[0]?.id, seed.s1.id],
      ),
    ),
    /story_passage_story_id_text_id_fkey/,
  );
});

test('0026 erases the scope of every erased story, including one that never had a text', async () => {
  const url = migrated.target.superUrl;
  for (const [story, at] of seed.erasedAt) {
    const row = (
      await scalarRows(
        url,
        `SELECT erased_at = $2::timestamptz AS same FROM text_scope WHERE id = $1`,
        [story, at],
      )
    )[0];
    assert.equal(row?.same, true, `scope of ${story} erased at ${at}`);
  }
  // The earliest evidence wins: the cancellation of 7 predates the tombstones of 8.
  assert.equal(
    seed.erasedByBoth.texts.every((t) => t.erasedAt === when(8)),
    true,
  );
  const noTexts = await scalar(
    url,
    `SELECT count(*)::text AS v FROM stored_text WHERE scope_id = '${seed.erasedByCancel.id}'`,
  );
  assert.equal(noTexts, '0');
  const live = await scalar(
    url,
    `SELECT count(*)::text AS v FROM text_scope WHERE id IN ('${seed.s1.id}', '${seed.s2.id}', '${seed.c1}', '${seed.c2}') AND erased_at IS NOT NULL`,
  );
  assert.equal(live, '0', 'live scopes stay live');
  for (const story of [seed.erasedWithTexts, seed.erasedByBoth]) {
    const reads = await readTexts(
      migrated.db,
      story.id,
      story.texts.map((t) => t.id),
    );
    assert.ok(reads.every((r) => r.state === 'erased'));
    const kept = await scalarRows(
      migrated.target.superUrl,
      'SELECT id, depth, chain_bytes, encoding FROM stored_text WHERE scope_id = $1',
      [story.id],
    );
    for (const text of story.texts) {
      const row = kept.find((r) => r.id === text.id);
      assert.equal(row?.depth, text.frame.depth, 'a tombstone keeps its depth');
      assert.equal(row.chain_bytes, text.frame.chainBytes);
      assert.equal(row.encoding, text.frame.encoding);
    }
  }
});

test('0026 shares one text per body of a collection and keeps search rows', async () => {
  const url = migrated.target.superUrl;
  const sharing = await scalarRows(
    url,
    `SELECT body_text_id FROM collection_document_version WHERE collection_id = $1 ORDER BY document_id`,
    [seed.c1],
  );
  const shared = seed.versions.filter((v) => v.collection === seed.c1);
  assert.equal(shared.length, sharing.length);
  const byDigest = new Map<string, Set<string>>();
  for (const row of await scalarRows(
    url,
    `SELECT v.document_id, v.body_text_id, t.digest FROM collection_document_version v
       JOIN stored_text t ON t.scope_id = v.collection_id AND t.id = v.body_text_id
      WHERE v.collection_id = $1`,
    [seed.c1],
  )) {
    const set = byDigest.get(String(row.digest)) ?? new Set<string>();
    set.add(String(row.body_text_id));
    byDigest.set(String(row.digest), set);
  }
  for (const set of byDigest.values()) {
    assert.equal(set.size, 1, 'versions with one body share one text id');
  }
  const twoVersions = shared.filter(
    (v) => v.digest === shared[0]?.digest,
  ).length;
  assert.equal(twoVersions, 2, 'the seed shares one body by two versions');
  // The same body in two collections is two texts.
  const sameDigest = await scalar(
    url,
    `SELECT count(DISTINCT id)::text AS v FROM stored_text WHERE digest = '${must(seed.contents[1]).frame.digest}'`,
  );
  assert.equal(sameDigest, '2');
  // Search rows: counts as seeded, each pointing at a text of its collection with its own digest.
  assert.equal(
    await scalar(url, 'SELECT count(*)::text AS v FROM collection_search_text'),
    '3',
  );
  assert.equal(
    await scalar(
      url,
      'SELECT count(*)::text AS v FROM collection_search_chunk',
    ),
    '6',
  );
  const mismatched = await scalar(
    url,
    `SELECT count(*)::text AS v FROM collection_search_text s
       LEFT JOIN stored_text t ON t.scope_id = s.collection_id AND t.id = s.text_id
      WHERE t.id IS NULL OR t.digest <> encode(sha256(convert_to(s.text, 'UTF8')), 'hex')`,
  );
  assert.equal(mismatched, '0');
  assert.equal(
    await scalar(
      url,
      `SELECT count(*)::text AS v FROM collection_search_chunk k
        JOIN collection_search_text s ON s.collection_id = k.collection_id AND s.text_id = k.text_id`,
    ),
    '6',
  );
});

test('0026 removes the old tables, the digest columns and the helper tables', async () => {
  const url = migrated.target.superUrl;
  const left = await scalar(
    url,
    `SELECT count(*)::text AS v FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND (c.relname IN ('story_text', 'collection_content') OR c.relname LIKE 'tp_cutover_%')`,
  );
  assert.equal(left, '0');
  const columns = await scalar(
    url,
    `SELECT count(*)::text AS v FROM information_schema.columns WHERE table_schema = 'public'
      AND ((table_name = 'collection_document_version' AND column_name = 'body_sha256')
        OR (table_name IN ('collection_search_text', 'collection_search_chunk') AND column_name = 'digest'))`,
  );
  assert.equal(columns, '0');
  assert.equal(
    await scalar(
      url,
      'SELECT count(*)::text AS v FROM drizzle.__drizzle_migrations',
    ),
    '27',
  );
});

test('erasing a migrated multilevel chain tombstones every level and keeps its depth', async () => {
  const story = seed.s1;
  const before = await scalarRows(
    migrated.target.superUrl,
    'SELECT id, depth, chain_bytes FROM stored_text WHERE scope_id = $1',
    [story.id],
  );
  assert.equal(Math.max(...before.map((r) => Number(r.depth))), 32);
  await migrated.db.transaction((tx) => eraseScope(tx, story.id));
  const reads = await readTexts(
    migrated.db,
    story.id,
    story.texts.map((t) => t.id),
  );
  assert.ok(reads.every((r) => r.state === 'erased'));
  const afterRows = await scalarRows(
    migrated.target.superUrl,
    'SELECT id, depth, chain_bytes, payload IS NULL AS gone, base_id IS NULL AS unbased FROM stored_text WHERE scope_id = $1',
    [story.id],
  );
  assert.equal(afterRows.length, before.length);
  for (const row of afterRows) {
    const was = before.find((r) => r.id === row.id);
    assert.equal(row.depth, was?.depth);
    assert.equal(row.chain_bytes, was?.chain_bytes);
    assert.equal(row.gone, true);
    assert.equal(row.unbased, true);
  }
  await migrated.close();
});

// ----- aborts: nothing changes ----------------------------------------------------------------

interface Snapshot {
  readonly counts: Row;
  readonly columns: string;
}

async function snapshot(target: Clone): Promise<Snapshot> {
  return withClient(target.superUrl, async (client) => {
    const counts = await client.query<Row>(
      `SELECT
         (SELECT count(*) FROM story_text)::int AS story_text,
         (SELECT count(*) FROM collection_content)::int AS collection_content,
         (SELECT count(*) FROM story_attempt)::int AS story_attempt,
         (SELECT count(*) FROM story_passage)::int AS story_passage,
         (SELECT count(*) FROM story_model_call)::int AS story_model_call,
         (SELECT count(*) FROM story_tool_call)::int AS story_tool_call,
         (SELECT count(*) FROM story_workspace_revision)::int AS story_workspace_revision,
         (SELECT count(*) FROM collection_document_version)::int AS versions,
         (SELECT count(*) FROM collection_search_text)::int AS search_text,
         (SELECT count(*) FROM collection_search_chunk)::int AS search_chunk,
         (SELECT count(*) FROM stored_text)::int AS stored_text,
         (SELECT count(*) FROM text_scope)::int AS text_scope,
         (SELECT count(*) FROM drizzle.__drizzle_migrations)::int AS ledger,
         (SELECT count(*) FROM pg_class WHERE relname LIKE 'tp_cutover_%')::int AS helpers,
         (SELECT count(*) FROM pg_constraint WHERE conname = ANY($1))::int AS new_keys`,
      [NEW_ONLY],
    );
    const columns = await client.query<{ v: string }>(
      `SELECT string_agg(table_name || '.' || column_name || ':' || is_nullable, ',' ORDER BY table_name, column_name) AS v
         FROM information_schema.columns WHERE table_schema = 'public'`,
    );
    return { counts: counts.rows[0] ?? {}, columns: columns.rows[0]?.v ?? '' };
  });
}

/** Applies a migration folder that must fail with `expected`, and shows that nothing at all changed. */
async function aborts(
  name: string,
  violate: ((client: pg.Client) => Promise<void>) | undefined,
  folder: string,
  expected: RegExp,
) {
  const target = await clone(name);
  if (violate) {
    await legacy(target, violate);
  }
  const before = await snapshot(target);
  assert.equal(before.counts.stored_text, 0);
  assert.equal(before.counts.ledger, 26, 'history up to 0025 is recorded');
  await assert.rejects(migrate(target, folder), (error: unknown) => {
    assert.match(messages(error), expected);
    return true;
  });
  assert.deepEqual(
    await snapshot(target),
    before,
    'the failed run changed nothing',
  );
}

// Stop cases of step 4.
test('abort: a story with both erased and live texts', async () => {
  await aborts(
    'mixed',
    async (client) => {
      const story = randomUUID();
      await insertStory(client, story);
      const ids = new Map<Frame, string>();
      await insertText(client, story, await rootFrame('live'), ids, {
        createdAt: when(1),
      });
      await insertText(client, story, await rootFrame('gone'), ids, {
        createdAt: when(1),
        erasedAt: when(2),
      });
    },
    HISTORY,
    /stopped: 1 stories have both erased and live texts/,
  );
});

test('abort: cancellation evidence next to a live text', async () => {
  await aborts(
    'cancelled-live',
    async (client) => {
      const story = randomUUID();
      await insertStory(client, story);
      await insertStep(client, story, { cancelledAt: when(2) });
      await insertText(client, story, await rootFrame('live'), new Map(), {
        createdAt: when(1),
      });
    },
    HISTORY,
    /stopped: 1 stories have cancellation evidence and a live text/,
  );
});

// Stop cases of step 6.
test('abort: an attempt whose step is missing', async () => {
  await aborts(
    'attempt',
    async (client) => {
      await insert(client, 'story_attempt', {
        id: randomUUID(),
        step_id: randomUUID(),
        number: 1,
        state: 'running',
        actor_id: 'actor',
        operation_id: randomUUID(),
        cap_microusd: 1,
        start_deadline: when(1),
      });
    },
    HISTORY,
    /stopped: 1 attempts have no story/,
  );
});

test('abort: a model call without an attempt', async () => {
  await aborts(
    'model-call',
    async (client) => {
      await insert(client, 'story_model_call', {
        id: randomUUID(),
        attempt_id: randomUUID(),
        ordinal: 1,
        deadline: when(1),
        input_text_id: seed.s1.texts[0]?.id,
        reservation_key: 'orphan',
        state: 'done',
      });
    },
    HISTORY,
    /stopped: 1 model calls have no story/,
  );
});

test('abort: a tool call without an attempt', async () => {
  await aborts(
    'tool-call',
    async (client) => {
      await insert(client, 'story_tool_call', {
        attempt_id: randomUUID(),
        effect_key: 'orphan',
        tool: 'write',
        input_digest: '0'.repeat(64),
        state: 'unknown',
      });
    },
    HISTORY,
    /stopped: 1 tool calls have no story/,
  );
});

test('abort: a workspace revision without an attempt', async () => {
  await aborts(
    'revision',
    async (client) => {
      await insert(client, 'story_workspace_revision', {
        step_id: seed.s1.step,
        path: 'orphan.md',
        revision: 1,
        text_id: null,
        deleted: true,
        attempt_id: randomUUID(),
        tool_call_key: 'orphan',
      });
    },
    HISTORY,
    /stopped: 1 workspace revisions have no story/,
  );
});

test('abort: a workspace revision whose step belongs to another story', async () => {
  await aborts(
    'revision-step',
    async (client) => {
      await insert(client, 'story_workspace_revision', {
        step_id: seed.s2.step,
        path: 'cross.md',
        revision: 1,
        text_id: null,
        deleted: true,
        attempt_id: seed.s1.attempt,
        tool_call_key: 'cross',
      });
    },
    HISTORY,
    /stopped: 1 workspace revisions name a step of another story/,
  );
});

// Assertion families 7a to 7f. A correct copy never fails them, so each case is either a legacy row only an
// old defect could have written (7b, 7c orphans, 7d, 7f: they pass every stop check) or a copy of 0026 with
// one step corrupted exactly where that family guards (7a, 7c counts, 7e).
const STEP_6 = '-- Step 6: backfill';

test('abort 7a: the text count of a scope differs', async () => {
  await aborts(
    '7a-count',
    undefined,
    broken(
      '7a-count',
      STEP_6,
      `DELETE FROM "stored_text" WHERE id = (SELECT t.id FROM "stored_text" t WHERE t.scope_id = '${seed.c1}' AND NOT EXISTS (SELECT 1 FROM "stored_text" d WHERE d.base_id = t.id) LIMIT 1);\n${STEP_6}`,
    ),
    /aborted: \d+ scopes differ in text count/,
  );
});

test('abort 7a: a story text differs from its source', async () => {
  await aborts(
    '7a-story',
    undefined,
    broken(
      '7a-story',
      'SELECT "id", "story_id", "digest", "byte_length", "encoding",',
      'SELECT "id", "story_id", "digest", "byte_length" + 1, "encoding",',
    ),
    /aborted: \d+ story texts differ from their source/,
  );
});

test('abort 7a: a collection text differs from its source', async () => {
  await aborts(
    '7a-collection',
    undefined,
    broken(
      '7a-collection',
      'c.digest, c.byte_length, c.encoding, b.text_id',
      'c.digest, c.byte_length + 1, c.encoding, b.text_id',
    ),
    /aborted: \d+ collection texts differ from their source/,
  );
});

test('abort 7b: a document version whose body has no content row', async () => {
  await aborts(
    '7b',
    async (client) => {
      await insert(client, 'collection_document_version', {
        collection_id: seed.c1,
        document_id: randomUUID(),
        from_edition: 1,
        version_id: randomUUID(),
        path: 'orphan.md',
        title: 'Orphan',
        media_type: 'text/markdown',
        body_sha256: 'f'.repeat(64),
      });
    },
    HISTORY,
    /aborted: 1 document versions do not resolve to their body/,
  );
});

test('abort 7c: a search row count changes', async () => {
  await aborts(
    '7c-count',
    undefined,
    broken(
      '7c-count',
      STEP_6,
      `DELETE FROM "collection_search_chunk" WHERE ctid = (SELECT ctid FROM "collection_search_chunk" LIMIT 1);\n${STEP_6}`,
    ),
    /aborted: 1 collections changed their version or search row count/,
  );
});

test('abort 7c: a search text without a content row', async () => {
  await aborts(
    '7c-text',
    async (client) => {
      await insert(client, 'collection_search_text', {
        collection_id: seed.c1,
        digest: 'e'.repeat(64),
        text: 'orphan',
        utf8_bytes: 6,
      });
    },
    HISTORY,
    /aborted: 1 search texts do not resolve to their text/,
  );
});

test('abort 7c: a search chunk without a content row', async () => {
  await aborts(
    '7c-chunk',
    async (client) => {
      await client.query(
        `INSERT INTO collection_search_chunk (collection_id, digest, chunk_ordinal, start_cp, end_cp, tsv)
         VALUES ($1, $2, 0, 0, 5, to_tsvector('simple', 'orphan'))`,
        [seed.c1, 'd'.repeat(64)],
      );
    },
    HISTORY,
    /aborted: 1 search chunks do not resolve to their text/,
  );
});

test('abort 7d: a passage names no text', async () => {
  await aborts(
    '7d',
    async (client) => {
      await insert(client, 'story_passage', {
        story_id: seed.s2.id,
        number: 2,
        title: 'Dangling',
        text_id: randomUUID(),
        options: '[]',
        provenance: 'authored',
        settings: '{}',
        at_hand: '[]',
      });
    },
    HISTORY,
    /aborted: 1 Story Play references name no stored text/,
  );
});

test('abort 7e: an erased story lacks an erased scope', async () => {
  const marking =
    'UPDATE "text_scope" sc SET "erased_at" = e.erased_at FROM "tp_cutover_erasure" e WHERE sc.id = e.story_id AND sc.erased_at IS NULL;';
  await aborts(
    '7e-scope',
    undefined,
    broken('7e-scope', marking, 'SELECT 1;'),
    /aborted: \d+ erased stories lack an erased scope/,
  );
});

test('abort 7e: a live text lies in an erased scope', async () => {
  const marking =
    'UPDATE "text_scope" sc SET "erased_at" = e.erased_at FROM "tp_cutover_erasure" e WHERE sc.id = e.story_id AND sc.erased_at IS NULL;';
  await aborts(
    '7e-live',
    undefined,
    broken(
      '7e-live',
      marking,
      `${marking}\nUPDATE "text_scope" SET "erased_at" = now() WHERE id = '${seed.s2.id}';`,
    ),
    /aborted: 1 live texts lie in erased scopes/,
  );
});

test('abort 7f: a passage names a text of another story', async () => {
  await aborts(
    '7f',
    async (client) => {
      await insert(client, 'story_passage', {
        story_id: seed.s2.id,
        number: 2,
        title: 'Foreign',
        text_id: seed.s1.texts[0]?.id,
        options: '[]',
        provenance: 'authored',
        settings: '{}',
        at_hand: '[]',
      });
    },
    HISTORY,
    /aborted: 1 Story Play references name a text of another story/,
  );
});

// Step 9: the composite keys and the old single-column keys coexist when the run fails after it.
test('abort after step 9: both key sets exist at the failure, and the rollback is complete', async () => {
  const lastOfStep9 =
    'CREATE INDEX "collection_document_version_body_text_idx" ON "collection_document_version" USING btree ("collection_id","body_text_id");--> statement-breakpoint';
  const probe = `DO $$
BEGIN
	RAISE EXCEPTION 'injected after step 9: new keys %, old keys %',
		(SELECT count(*) FROM pg_constraint WHERE conname = ANY(ARRAY['story_attempt_story_id_step_id_fkey', 'story_passage_story_id_text_id_fkey', 'collection_document_version_collection_id_body_text_id_fkey'])),
		(SELECT count(*) FROM pg_constraint WHERE conname = ANY(ARRAY['story_attempt_step_id_fkey', 'story_passage_text_id_fkey', 'collection_document_version_body_sha256_fkey']));
END
$$;${SEPARATOR}`;
  await aborts(
    'step9',
    undefined,
    broken('step9', lastOfStep9, `${lastOfStep9}\n${probe}`),
    /injected after step 9: new keys 3, old keys 3/,
  );
});
