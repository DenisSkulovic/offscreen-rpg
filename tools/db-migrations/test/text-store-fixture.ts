// Fixture of the migration 0027 suites: provisioning, legacy seed and clones on a real PostgreSQL.
// (Specification test of migration 0027 (the text store cutover) on a real PostgreSQL.
//
// DB_TEST_ADMIN_URL names a loopback superuser of a throwaway instance, never a real one. The suite
// creates the `game_migrate` and `game_runtime` roles the history expects (refusing to adopt existing
// ones), builds the schema of migration 0026 from a copy of the history without 0027, seeds old-format
// data with real codec frames, and keeps that database as a template. Every case clones the template,
// applies the real 0027 (or a deliberately broken copy of it) through the production migrator, and drops
// what it created. Legacy data is written as a superuser with triggers and foreign keys off
// (session_replication_role = replica), because legacy rows that violate the old keys are exactly what the
// stop cases and assertion families have to meet. Serial use only. Not part of the provider-free default run.)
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
import pg from 'pg';
import { createMigrationService } from '@offscreen/db/migrate';
import {
  createTextEncoding,
  calculateDigest,
} from '@offscreen/text-versioning';

const textEncoding = createTextEncoding();

export const HISTORY = path.resolve(
  __dirname,
  '../../../../packages/foundation/db/migrations',
);
export const ROLES = ['game_migrate', 'game_runtime'];
export const ORDINARY =
  'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
export const MIGRATION = '0027_text_store_cutover.sql';
export const SEPARATOR = '--> statement-breakpoint';
export const NEW_ONLY = [
  'collection_document_version_collection_id_body_text_id_fkey',
  'story_attempt_story_id_step_id_fkey',
  'story_model_call_story_id_input_text_id_fkey',
  'story_passage_story_id_text_id_fkey',
  'story_workspace_revision_story_id_text_id_fkey',
];

// ---------------------------------------------------------------------------------------------
// Database plumbing
// ---------------------------------------------------------------------------------------------

export function at(
  base: URL,
  user: string,
  password: string,
  database: string,
) {
  const url = new URL(base);
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
}

export async function withClient<T>(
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

export async function run(url: string, statements: readonly string[]) {
  await withClient(url, async (client) => {
    for (const statement of statements) {
      await client.query(statement);
    }
  });
}

export type Row = Record<string, unknown>;

export function must<T>(value: T | undefined): T {
  assert.ok(value !== undefined);
  return value;
}

export async function insert(client: pg.Client, table: string, row: Row) {
  const columns = Object.keys(row);
  const marks = columns.map((_, index) => `$${String(index + 1)}`);
  await client.query(
    `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(', ')}) VALUES (${marks.join(', ')})`,
    Object.values(row),
  );
}

export async function scalar(url: string, text: string): Promise<string> {
  return withClient(url, async (client) => {
    const result = await client.query<{ v: string }>(text);
    return result.rows[0]?.v ?? '';
  });
}

export const admin = process.env.DB_TEST_ADMIN_URL;
export const adminBase = new URL(admin ?? 'postgres://invalid');
export const suffix = randomBytes(4).toString('hex');
export const password = randomBytes(12).toString('hex');
export const baseDatabase = `tpc_base_${suffix}`;
export const createdDatabases: string[] = [];
export const createdRoles: string[] = [];
export const scratch = mkdtempSync(path.join(tmpdir(), 'tp-cutover-'));

export interface Clone {
  readonly database: string;
  readonly migratorUrl: string;
  readonly runtimeUrl: string;
  readonly superUrl: string;
}

export async function clone(name: string): Promise<Clone> {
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
export async function legacy(
  target: Clone,
  work: (client: pg.Client) => Promise<void>,
) {
  await withClient(target.superUrl, async (client) => {
    await client.query('SET session_replication_role = replica');
    await work(client);
  });
}

/**
 * A copy of the history in a scratch folder, optionally without 0027 and with 0027 rewritten. It stops at
 * `through` (default: the text-store cutover); later migrations are other cutovers with their own suites.
 */
export function historyCopy(
  name: string,
  options: {
    without0027?: boolean;
    patch?: (sql: string) => string;
    through?: string;
  },
): string {
  const folder = path.join(scratch, name);
  mkdirSync(path.join(folder, 'meta'), { recursive: true });
  const through = options.through ?? MIGRATION;
  const upToCutover = (file: string) => file <= through;
  for (const file of readdirSync(HISTORY).filter(
    (f) => f.endsWith('.sql') && upToCutover(f),
  )) {
    if (file === MIGRATION && options.without0027) {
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
      typeof entry === 'object' &&
      entry !== null &&
      'tag' in entry &&
      typeof entry.tag === 'string' &&
      upToCutover(`${entry.tag}.sql`) &&
      !(options.without0027 && entry.tag === MIGRATION.slice(0, -4)),
  );
  writeFileSync(
    path.join(folder, 'meta', '_journal.json'),
    JSON.stringify({ ...journal, entries: kept }),
  );
  return folder;
}

/** The real 0027 with one exact snippet replaced; a drifted snippet fails the test, not silently passes. */
export function broken(
  name: string,
  snippet: string,
  replacement: string,
): string {
  return historyCopy(name, {
    patch: (sql) => {
      assert.ok(sql.includes(snippet), `0027 no longer contains: ${snippet}`);
      return sql.replace(snippet, () => replacement);
    },
  });
}

export function migrate(target: Clone, folder: string) {
  return createMigrationService().applyMigrations(
    {
      connectionString: target.migratorUrl,
      expectedDatabase: target.database,
      expectedRole: 'game_migrate',
    },
    folder,
  );
}

export function messages(error: unknown): string {
  const out: string[] = [];
  for (let e = error; e instanceof Error; e = e.cause) {
    out.push(e.message);
  }
  return out.join(' | ');
}

// ---------------------------------------------------------------------------------------------
// Legacy data with real codec frames
// ---------------------------------------------------------------------------------------------

export interface Frame {
  readonly text: string;
  readonly digest: string;
  readonly byteLength: number;
  readonly encoding: string;
  readonly payload: Buffer;
  readonly depth: number;
  readonly chainBytes: number;
  readonly base?: Frame;
}

export async function rootFrame(text: string): Promise<Frame> {
  const frame = await textEncoding.encodeFull(text);
  return {
    text,
    digest: calculateDigest(text),
    byteLength: Buffer.byteLength(text),
    encoding: frame.encoding,
    payload: frame.payload,
    depth: 0,
    chainBytes: 0,
  };
}

export async function deltaFrame(text: string, base: Frame): Promise<Frame> {
  const frame = await textEncoding.encodeDelta(text, base.text);
  return {
    text,
    digest: calculateDigest(text),
    byteLength: Buffer.byteLength(text),
    encoding: frame.encoding,
    payload: frame.payload,
    depth: base.depth + 1,
    chainBytes: base.chainBytes + frame.payload.length,
    base,
  };
}

/** A root and 32 deltas, each against the one before: depth 0 to 32. */
export async function chain(seed: string): Promise<Frame[]> {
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

export interface StoryText {
  readonly id: string;
  readonly frame: Frame;
  readonly createdAt: string;
  readonly erasedAt: string | null;
}

export interface Story {
  readonly id: string;
  readonly texts: StoryText[];
  readonly step: string;
  readonly attempt: string;
}

export interface Content {
  readonly collection: string;
  readonly frame: Frame;
}

export interface Seed {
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

export const when = (day: number) =>
  `2026-0${String(day)}-0${String(day)}T01:02:03.456789Z`;

export async function insertStory(client: pg.Client, story: string) {
  await insert(client, 'story', {
    id: story,
    title: 'Story',
    lifecycle: 'active',
    managed_collection_id: randomUUID(),
    current_configuration_revision: 1,
  });
}

export async function insertStep(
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

export async function insertText(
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

export async function insertContent(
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

export async function insertSearch(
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

export async function seedLegacy(client: pg.Client): Promise<Seed> {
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

export async function provision(): Promise<Seed> {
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
  // The "before" state: the real history up to and including 0026.
  await createMigrationService().applyMigrations(
    {
      connectionString: at(adminBase, 'game_migrate', password, baseDatabase),
      expectedDatabase: baseDatabase,
      expectedRole: 'game_migrate',
    },
    historyCopy('before', { without0027: true }),
  );
  return withClient(superUrl, seedLegacy);
}

export async function teardown() {
  if (admin) {
    for (const database of createdDatabases) {
      await run(admin, [`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`]);
    }
    for (const role of createdRoles.reverse()) {
      await run(admin, [`DROP ROLE IF EXISTS ${role}`]);
    }
  }
  rmSync(scratch, { recursive: true, force: true });
}

/** Legacy rows on which 0027 stops or aborts: the violation, the error 0027 raises and the preflight check that counts it. */
export function dataCases(seedOf: () => Seed) {
  return [
    {
      name: 'mixed',
      check: 'step4 stories with both erased and live texts',
      expected: /stopped: 1 stories have both erased and live texts/,
      violate: async (client: pg.Client) => {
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
    },
    {
      name: 'cancelled-live',
      check: 'step4 stories with cancellation evidence and a live text',
      expected: /stopped: 1 stories have cancellation evidence and a live text/,
      violate: async (client: pg.Client) => {
        const story = randomUUID();
        await insertStory(client, story);
        await insertStep(client, story, { cancelledAt: when(2) });
        await insertText(client, story, await rootFrame('live'), new Map(), {
          createdAt: when(1),
        });
      },
    },
    {
      name: 'attempt',
      check: 'step6 attempts with no story',
      expected: /stopped: 1 attempts have no story/,
      violate: async (client: pg.Client) => {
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
    },
    {
      name: 'model-call',
      check: 'step6 story model call rows with no story',
      expected: /stopped: 1 model calls have no story/,
      violate: async (client: pg.Client) => {
        await insert(client, 'story_model_call', {
          id: randomUUID(),
          attempt_id: randomUUID(),
          ordinal: 1,
          deadline: when(1),
          input_text_id: seedOf().s1.texts[0]?.id,
          reservation_key: 'orphan',
          state: 'done',
        });
      },
    },
    {
      name: 'tool-call',
      check: 'step6 story tool call rows with no story',
      expected: /stopped: 1 tool calls have no story/,
      violate: async (client: pg.Client) => {
        await insert(client, 'story_tool_call', {
          attempt_id: randomUUID(),
          effect_key: 'orphan',
          tool: 'write',
          input_digest: '0'.repeat(64),
          state: 'unknown',
        });
      },
    },
    {
      name: 'revision',
      check: 'step6 story workspace revision rows with no story',
      expected: /stopped: 1 workspace revisions have no story/,
      violate: async (client: pg.Client) => {
        await insert(client, 'story_workspace_revision', {
          step_id: seedOf().s1.step,
          path: 'orphan.md',
          revision: 1,
          text_id: null,
          deleted: true,
          attempt_id: randomUUID(),
          tool_call_key: 'orphan',
        });
      },
    },
    {
      name: 'revision-step',
      check: 'step6 workspace revisions naming a step of another story',
      expected: /stopped: 1 workspace revisions name a step of another story/,
      violate: async (client: pg.Client) => {
        await insert(client, 'story_workspace_revision', {
          step_id: seedOf().s2.step,
          path: 'cross.md',
          revision: 1,
          text_id: null,
          deleted: true,
          attempt_id: seedOf().s1.attempt,
          tool_call_key: 'cross',
        });
      },
    },
    {
      name: '7b',
      check: '7b document versions whose body has no content row',
      expected: /aborted: 1 document versions do not resolve to their body/,
      violate: async (client: pg.Client) => {
        await insert(client, 'collection_document_version', {
          collection_id: seedOf().c1,
          document_id: randomUUID(),
          from_edition: 1,
          version_id: randomUUID(),
          path: 'orphan.md',
          title: 'Orphan',
          media_type: 'text/markdown',
          body_sha256: 'f'.repeat(64),
        });
      },
    },
    {
      name: '7c-text',
      check: '7c search texts with no content row',
      expected: /aborted: 1 search texts do not resolve to their text/,
      violate: async (client: pg.Client) => {
        await insert(client, 'collection_search_text', {
          collection_id: seedOf().c1,
          digest: 'e'.repeat(64),
          text: 'orphan',
          utf8_bytes: 6,
        });
      },
    },
    {
      name: '7c-chunk',
      check: '7c search chunks with no content row',
      expected: /aborted: 1 search chunks do not resolve to their text/,
      violate: async (client: pg.Client) => {
        await client.query(
          `INSERT INTO collection_search_chunk (collection_id, digest, chunk_ordinal, start_cp, end_cp, tsv)
         VALUES ($1, $2, 0, 0, 5, to_tsvector('simple', 'orphan'))`,
          [seedOf().c1, 'd'.repeat(64)],
        );
      },
    },
    {
      name: '7d',
      check: '7d story play references naming no text',
      expected: /aborted: 1 Story Play references name no stored text/,
      violate: async (client: pg.Client) => {
        await insert(client, 'story_passage', {
          story_id: seedOf().s2.id,
          number: 2,
          title: 'Dangling',
          text_id: randomUUID(),
          options: '[]',
          provenance: 'authored',
          settings: '{}',
          at_hand: '[]',
        });
      },
    },
    {
      name: '7f',
      check: '7f story play references naming a text of another story',
      expected: /aborted: 1 Story Play references name a text of another story/,
      violate: async (client: pg.Client) => {
        await insert(client, 'story_passage', {
          story_id: seedOf().s2.id,
          number: 2,
          title: 'Foreign',
          text_id: seedOf().s1.texts[0]?.id,
          options: '[]',
          provenance: 'authored',
          settings: '{}',
          at_hand: '[]',
        });
      },
    },
    {
      name: 'over-limit',
      check:
        'step 3/5: would violate stored_text check stored_text_byte_length_check',
      expected: /violates check constraint "stored_text_byte_length_check"/,
      violate: async (client: pg.Client) => {
        const story = randomUUID();
        await insertStory(client, story);
        const frame = { ...(await rootFrame('big')), byteLength: 8388609 };
        await insertText(client, story, frame, new Map(), {
          createdAt: when(1),
        });
      },
    },
    {
      name: 'root-depth',
      check:
        'step 3/5: would violate stored_text check stored_text_root_depth_check',
      expected: /violates check constraint "stored_text_root_depth_check"/,
      violate: async (client: pg.Client) => {
        const story = randomUUID();
        await insertStory(client, story);
        const frame = { ...(await rootFrame('deep')), depth: 1 };
        await insertText(client, story, frame, new Map(), {
          createdAt: when(1),
        });
      },
    },
  ];
}
