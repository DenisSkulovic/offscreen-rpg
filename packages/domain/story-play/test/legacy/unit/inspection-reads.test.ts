import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Db } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { AttemptView, OperationView } from '@offscreen/usage/composition';
import * as tables from '../../../src/legacy/db/tables/index.js';
import { AuditUnavailable } from '../../../src/legacy/inspection/audit.js';
import { inspectionConfigSchema } from '../../../src/legacy/inspection/config.js';
import { listAttemptEvents } from '../../../src/legacy/inspection/events.js';
import {
  decodeEventCursor,
  encodeEventCursor,
} from '../../../src/legacy/inspection/event-cursor.js';
import {
  decodeExpenseCursor,
  encodeExpenseCursor,
  expensePageOf,
} from '../../../src/legacy/inspection/expense-page.js';
import {
  decodeChangesCursor,
  encodeChangesCursor,
  pageOf,
  readPublicationChanges,
} from '../../../src/legacy/inspection/publication-changes.js';
import type { PublicationChangesPage } from '../../../src/legacy/schemas/inspection.js';
import { readWorkbench } from '../../../src/legacy/inspection/workbench.js';
import * as schemas from '../../../src/legacy/schemas/index.js';
import { headRow } from '../../fixtures/rows.js';
import { attemptView } from '../../fixtures/usage-rows.js';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const USER = id(1);
const STORY = id(2);
const ATTEMPT = id(3);
const ADMISSION = id(4);
const actor = { userId: USER };
const cfg = inspectionConfigSchema.parse({
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  DEV_INSPECTORS: USER,
});
const NOW = '2026-12-07 10:00:00+00';
const base = { storyId: STORY, requestCorrelation: 'request-1' };

interface Statement {
  readonly sql: string;
  readonly params: unknown[];
}

/** Scripted rows per select, in order; audit inserts are recorded apart. */
function fakeDb(results: unknown[][][], auditDown = false) {
  const queue = [...results];
  const selects: Statement[] = [];
  const audits: unknown[][] = [];
  const { db } = scriptedDatabase(({ text: sql, values: params }) => {
    if (/^(begin|commit|rollback)/.test(sql)) {
      return [];
    }
    if (sql.startsWith('insert into "story_diagnostic_access"')) {
      if (auditDown) {
        return new Error('down');
      }
      audits.push([...params]);
      return [];
    }
    selects.push({ sql, params: [...params] });
    // Rows are read by position, which is the select's column order.
    return (queue.shift() ?? []).map((row) =>
      Object.fromEntries(row.entries()),
    );
  });
  return { db, selects, audits };
}

type WorkbenchOk = Extract<
  Awaited<ReturnType<typeof readWorkbench>>,
  { kind: 'ok' }
>;
type EventsOk = Extract<
  Awaited<ReturnType<typeof listAttemptEvents>>,
  { kind: 'ok' }
>;
// `kind` is 'ok' | 'corrupt' on the one member that carries a page; the guard below pins 'ok'.
type PublicationChangesOk = Extract<
  Awaited<ReturnType<typeof readPublicationChanges>>,
  { page: unknown }
>;

function requireWorkbenchOk(
  result: Awaited<ReturnType<typeof readWorkbench>>,
): WorkbenchOk {
  if (result.kind !== 'ok') {
    assert.fail(`expected ok workbench, got ${result.kind}`);
  }
  return result;
}

function requireEventsOk(
  page: Awaited<ReturnType<typeof listAttemptEvents>>,
): EventsOk {
  if (page.kind !== 'ok') {
    assert.fail(`expected ok events, got ${page.kind}`);
  }
  return page;
}

function requirePublicationChangesOk(
  read: Awaited<ReturnType<typeof readPublicationChanges>>,
): PublicationChangesOk {
  if (read.kind !== 'ok') {
    assert.fail(`expected ok publication changes, got ${read.kind}`);
  }
  return read;
}

type AvailablePublicationPage = Extract<
  PublicationChangesPage,
  { state: 'available' }
>;

function requireAvailablePublicationPage(
  page: PublicationChangesPage,
): AvailablePublicationPage {
  if (page.state !== 'available') {
    assert.fail('expected available publication page');
  }
  return page;
}

function lastSelect(run: ReturnType<typeof fakeDb>) {
  return headRow(run.selects.slice(-1), 'last select');
}

const member = [['member-1', USER, false, true, true]];
const live = [['development-inspection']];
const authorized = [member, live];

const attemptRow = (over: {
  purpose?: string;
  attempt?: string | null;
  status?: string | null;
  configurationRevision?: number;
  baseSequence?: number;
  chosenOptionOrdinal?: number | null;
  publication?: [string, string | null, number];
}) => {
  const attempt = over.attempt === undefined ? ATTEMPT : over.attempt;
  return [
    ADMISSION,
    over.purpose ?? 'continuation',
    null,
    null,
    over.configurationRevision ?? 1,
    over.baseSequence ?? 0,
    over.chosenOptionOrdinal ?? null,
    attempt,
    attempt && 1,
    attempt && (over.status ?? 'running'),
    attempt && 'started',
    null,
    null,
    ...(over.publication ?? [null, null, null]),
  ];
};
const step = (n: number, reason: string | null = null) => [
  String(n),
  `step-${String(n)}`,
  '1',
  'turn-1',
  null,
  'dispatched',
  reason,
  NOW,
  NOW,
  null,
];
const effect = (n: number) => [
  n,
  `effect-${String(n)}`,
  'read_file',
  '1',
  'ok',
  null,
  NOW,
  NOW,
];

const outcome = (audit: unknown[] | undefined) =>
  ['workbench-manifest', 'attempt-events']
    .flatMap((action) => (audit?.includes(action) ? [action] : []))
    .concat(
      ['ok', 'denied', 'not-found', 'invalid-cursor'].filter((o) =>
        audit?.includes(o),
      ),
    );

test('a foreign story and a foreign attempt give one not-found, each audited', async () => {
  const reads = [
    (db: Db) => readWorkbench(db, cfg, actor, { ...base, attemptId: ATTEMPT }),
    (db: Db) =>
      listAttemptEvents(db, cfg, actor, { ...base, attemptId: ATTEMPT }),
  ];
  for (const [index, read] of reads.entries()) {
    const action = index === 0 ? 'workbench-manifest' : 'attempt-events';
    // No membership, then no designation: nothing of the story is read.
    for (const found of [[[]], [member, []]]) {
      const denied = fakeDb(found);
      assert.deepEqual(await read(denied.db), { kind: 'not-found' });
      assert.equal(denied.selects.length, found.length);
      assert.deepEqual(outcome(denied.audits[0]), [action, 'denied']);
    }
    const missing = fakeDb([...authorized, [], []]);
    assert.deepEqual(await read(missing.db), { kind: 'not-found' });
    assert.deepEqual(outcome(missing.audits[0]), [action, 'not-found']);
    // The attempt lookup is bound to the authorized story.
    assert.ok(lastSelect(missing).params.includes(STORY));
    assert.ok(
      !missing.selects.some((s) => /story_play_(step|tool_effect)/.test(s.sql)),
    );
  }
});

test('an audit failure discloses nothing; a denial stays not-found', async () => {
  const results = [...authorized, [], [], []];
  await assert.rejects(
    readWorkbench(fakeDb(results, true).db, cfg, actor, base),
    AuditUnavailable,
  );
  assert.deepEqual(
    await readWorkbench(fakeDb([[]], true).db, cfg, actor, base),
    { kind: 'not-found' },
  );
});

test('a manifest names the selected attempt and what is recorded', async () => {
  const run = fakeDb([
    ...authorized,
    [attemptRow({})],
    [['2', '5']],
    [['0', null]],
  ]);
  const { workbench } = requireWorkbenchOk(
    await readWorkbench(run.db, cfg, actor, base),
  );
  assert.equal(workbench.phase, 'writing');
  assert.deepEqual(workbench.sections, {
    steps: { state: 'available', count: 2 },
    effects: { state: 'unavailable', coverage: 'not recorded' },
  });
  const cursor = workbench.cursor;
  assert.ok(cursor);
  assert.deepEqual(decodeEventCursor(STORY, ATTEMPT, cursor), {
    step: 5,
    effect: 0,
  });
  assert.equal(run.audits.length, 1);
  assert.deepEqual(outcome(run.audits[0]), ['workbench-manifest', 'ok']);
});

test('an authored publication has no trace and counts nothing', async () => {
  const row = attemptRow({
    purpose: 'prepared-opening',
    attempt: null,
    publication: [id(7), null, 1],
  });
  const run = fakeDb([...authorized, [row]]);
  const authoredWorkbench = requireWorkbenchOk(
    await readWorkbench(run.db, cfg, actor, base),
  ).workbench;
  const na = { state: 'unavailable', coverage: 'not applicable' };
  assert.deepEqual(authoredWorkbench.sections, { steps: na, effects: na });
  assert.equal(authoredWorkbench.cursor, null);
  const selected = authoredWorkbench.selected;
  assert.ok(selected);
  assert.equal(selected.publicationSequence, 1);
  assert.equal(selected.publicationId, id(7));
  assert.equal(run.selects.length, 3);
});

test('a retried admission gives its publication to the publishing attempt only', async () => {
  const failed = attemptRow({
    status: 'failed_known',
    publication: [id(7), id(8), 2],
  });
  const run = fakeDb([...authorized, [failed], [['0', null]], [['0', null]]]);
  const failedWorkbench = requireWorkbenchOk(
    await readWorkbench(run.db, cfg, actor, base),
  ).workbench;
  assert.equal(failedWorkbench.phase, 'failed');
  const selected = failedWorkbench.selected;
  assert.ok(selected);
  assert.equal(selected.publicationSequence, null);
  assert.equal(selected.publicationId, null);
});

const PROFILE = id(20);
const PROFILE_REVISION = id(21);
const COLLECTION = id(22);
const profileRow = (name = 'Plain teller') => [
  PROFILE,
  PROFILE_REVISION,
  4,
  name,
];
const skillRow = (n: number) => [id(100 + n), `skill-${String(n)}`, n];
const referenceRow = (n: number) => [`ref-${String(n)}`, COLLECTION, n];
const withContext = (
  context: unknown[][][],
  attempt = attemptRow({ configurationRevision: 3, chosenOptionOrdinal: 0 }),
) =>
  fakeDb([...authorized, [attempt], [['0', null]], [['0', null]], ...context]);
const readContext = async (run: ReturnType<typeof fakeDb>) =>
  requireWorkbenchOk(await readWorkbench(run.db, cfg, actor, base)).workbench;
const CORRUPT = { state: 'unavailable', coverage: 'corrupt' };

test('the context is the admission-pinned configuration, as metadata only', async () => {
  const run = withContext([
    [profileRow()],
    range(2, skillRow),
    range(2, referenceRow),
  ]);
  const workbench = await readContext(run);
  assert.deepEqual(workbench.context, {
    state: 'available',
    configurationRevision: 3,
    baseSequence: 0,
    chosenOptionOrdinal: 0,
    profile: {
      profileId: PROFILE,
      revisionId: PROFILE_REVISION,
      revision: 4,
      name: 'Plain teller',
    },
    skills: [
      { skillVersionId: id(101), name: 'skill-1', version: 1 },
      { skillVersionId: id(102), name: 'skill-2', version: 2 },
    ],
    skillsTruncated: false,
    references: [
      { alias: 'ref-1', collectionId: COLLECTION, edition: 1 },
      { alias: 'ref-2', collectionId: COLLECTION, edition: 2 },
    ],
  });
  // The admission's own revision is bound, never the story's current one, and no body,
  // description, direction, digest or skill tree is selected.
  const profile = run.selects.at(-3);
  const skills = run.selects.at(-2);
  const references = run.selects.at(-1);
  assert.ok(profile && skills && references);
  assert.ok(profile.params.includes(3));
  assert.ok(references.params.includes(3));
  assert.ok(skills.params.includes(101));
  assert.match(skills.sql, /order by "skill_version"."id"/);
  assert.match(
    references.sql,
    /order by "story_configuration_reference"."alias"/,
  );
  for (const { sql } of [profile, skills, references]) {
    assert.doesNotMatch(
      sql,
      /"body"|description|direction|digest|"tree"|presentation|created_by|creative|settings/,
    );
  }
  assert.equal(run.audits.length, 1);
});

test('more than 100 configured skills show the first 100 and say so', async () => {
  const run = withContext([[profileRow()], range(101, skillRow), []]);
  const { context } = await readContext(run);
  if (context.state !== 'available') {
    assert.fail(`expected available context, got ${context.state}`);
  }
  assert.equal(context.skills.length, 100);
  assert.equal(context.skillsTruncated, true);
  const lastSkill = context.skills.at(-1);
  assert.ok(lastSkill);
  assert.equal(lastSkill.name, 'skill-100');
});

test('missing, oversized or malformed context is corrupt, not partial', async () => {
  const cases: unknown[][][][] = [
    [[]],
    [[profileRow()], [], range(5, referenceRow)],
    [[profileRow('')], [], []],
    [[profileRow('x'.repeat(121))], [], []],
    [[profileRow()], [['not-a-uuid', 'skill', 1]], []],
  ];
  for (const context of cases) {
    assert.deepEqual(
      (await readContext(withContext(context))).context,
      CORRUPT,
    );
  }
  // A name of exactly 120 code points is valid even when it takes 240 UTF-16 units.
  const wide = await readContext(
    withContext([[profileRow('\u{1F600}'.repeat(120))], [], []]),
  );
  assert.equal(wide.context.state, 'available');
});

test('authored and absent selections read no context and the token follows it', async () => {
  const authored = fakeDb([
    ...authorized,
    [attemptRow({ purpose: 'prepared-opening', attempt: null })],
  ]);
  assert.deepEqual((await readContext(authored)).context, {
    state: 'unavailable',
    coverage: 'not applicable',
  });
  const none = fakeDb([...authorized, []]);
  assert.deepEqual((await readContext(none)).context, {
    state: 'unavailable',
    coverage: 'not recorded',
  });
  const good = await readContext(withContext([[profileRow()], [], []]));
  const bad = await readContext(withContext([[]]));
  const later = await readContext(
    withContext(
      [[profileRow()], [], []],
      attemptRow({ configurationRevision: 4 }),
    ),
  );
  assert.equal(new Set([good.revision, bad.revision, later.revision]).size, 3);
});

const events = (db: Db, after?: string) =>
  listAttemptEvents(db, cfg, actor, { ...base, attemptId: ATTEMPT, after });
const owned = [[ATTEMPT]];
const range = <T>(n: number, row: (i: number) => T) =>
  Array.from({ length: n }, (_, i) => row(i + 1));

test('events page by each ordinal, at most 100 rows, with one audit row', async () => {
  const run = fakeDb([
    ...authorized,
    owned,
    range(60, (i) => step(i)),
    range(41, effect),
  ]);
  const page = requireEventsOk(await events(run.db));
  assert.equal(page.steps.length, 60);
  assert.equal(page.effects.length, 40);
  assert.equal(page.more, true);
  assert.deepEqual(decodeEventCursor(STORY, ATTEMPT, page.cursor), {
    step: 60,
    effect: 40,
  });
  assert.equal(run.audits.length, 1);
  assert.deepEqual(outcome(run.audits[0]), ['attempt-events', 'ok']);
  // No body, digest or served observation is selected.
  for (const { sql } of run.selects) {
    assert.doesNotMatch(sql, /digest|served_observations|manifest|content/);
  }

  const next = fakeDb([...authorized, owned, [], []]);
  const rest = requireEventsOk(await events(next.db, page.cursor));
  const stepSelect = next.selects[3];
  const effectSelect = next.selects[4];
  assert.ok(stepSelect && effectSelect);
  assert.ok(stepSelect.params.map(String).includes('60'));
  assert.ok(effectSelect.params.includes(40));
  assert.equal(rest.cursor, page.cursor);
  assert.equal(rest.more, false);
});

test('events stop at the byte bound and still progress past one large row', async () => {
  const big = 'r'.repeat(100 * 1024);
  const run = fakeDb([
    ...authorized,
    owned,
    range(3, (i) => step(i, big)),
    [effect(1)],
  ]);
  const page = requireEventsOk(await events(run.db));
  assert.deepEqual([page.steps.length, page.effects.length], [2, 0]);
  assert.equal(page.more, true);

  const huge = fakeDb([
    ...authorized,
    owned,
    [step(1, 'r'.repeat(300 * 1024))],
    [],
  ]);
  const one = requireEventsOk(await events(huge.db));
  assert.equal(one.steps.length, 1);
});

test('a cursor is bound to its story and attempt', async () => {
  const at = { step: 1, effect: 1 };
  for (const cursor of [
    'junk',
    encodeEventCursor(id(9), ATTEMPT, at),
    encodeEventCursor(STORY, id(9), at),
  ]) {
    const run = fakeDb([...authorized, owned]);
    assert.deepEqual(await events(run.db, cursor), { kind: 'invalid-cursor' });
    assert.equal(run.selects.length, 3);
    assert.deepEqual(outcome(run.audits[0]), [
      'attempt-events',
      'invalid-cursor',
    ]);
  }
});

test('the DTO value lists equal the table lists', () => {
  const pairs = [
    [schemas.inspectionPurposeSchema, tables.ADMISSION_PURPOSES],
    [schemas.inspectionAttemptStatusSchema, tables.ATTEMPT_STATUSES],
    [schemas.inspectionStepStatusSchema, tables.STEP_STATUSES],
    [schemas.inspectionEffectStatusSchema, tables.TOOL_EFFECT_STATUSES],
  ] as const;
  for (const [schema, values] of pairs) {
    assert.deepEqual(schema.options, [...values]);
  }
});

const PUBLICATION = id(30);
const scope = {
  storyId: STORY,
  publicationId: PUBLICATION,
  sequence: 2,
  baseEdition: 1,
  edition: 2,
  provenance: 'generated',
};
const docId = (n: number) => id(500 + n);
const delta = (
  n: number,
  before: [string, string] | null,
  after: [string, string] | null,
  role: string | null,
): [
  string,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
] => [
  docId(n),
  before?.[0] ?? null,
  before?.[1] ?? null,
  after?.[0] ?? null,
  after?.[1] ?? null,
  role,
];
const target = [[2, id(31), 2, 'generated', id(22)]];
const publicationChanges = (results: unknown[][][], after?: string) => {
  const run = fakeDb([...authorized, ...results]);
  return {
    run,
    result: readPublicationChanges(run.db, cfg, actor, {
      ...base,
      publicationId: PUBLICATION,
      after,
    }),
  };
};

test('a delta labels added, removed, moved and changed from the interval ends', () => {
  const page = pageOf(
    scope,
    [
      delta(1, null, [id(1), 'a.md'], 'passage'),
      delta(2, [id(2), 'b.md'], null, null),
      delta(3, [id(3), 'c.md'], [id(4), 'd.md'], 'supporting'),
      delta(4, [id(5), 'e.md'], [id(6), 'e.md'], 'supporting'),
    ].map((row) => {
      const [documentId, bv, bp, av, ap, role] = row;
      assert.ok(documentId);
      return {
        documentId,
        beforeVersionId: bv,
        beforePath: bp,
        afterVersionId: av,
        afterPath: ap,
        role: role,
      };
    }),
  );
  if (page.state !== 'available') {
    assert.fail(`expected available page, got ${page.state}`);
  }
  assert.deepEqual(
    page.changes.map((c) => [c.kind, c.role]),
    [
      ['added', 'passage'],
      ['removed', null],
      ['moved', 'supporting'],
      ['changed', 'supporting'],
    ],
  );
  assert.equal(page.nextCursor, null);
});

const row = (n: number, role: string | null = 'passage') => ({
  documentId: docId(n),
  beforeVersionId: null,
  beforePath: null,
  afterVersionId: id(1000 + n),
  afterPath: `p/${String(n)}.md`,
  role,
});

test('a page is 50 rows and the 51st makes the cursor', () => {
  const page = pageOf(
    scope,
    Array.from({ length: 51 }, (_, n) => row(n)),
  );
  if (page.state !== 'available') {
    assert.fail(`expected available page, got ${page.state}`);
  }
  assert.equal(page.changes.length, 50);
  assert.equal(
    page.nextCursor,
    encodeChangesCursor(STORY, PUBLICATION, docId(49)),
  );
  assert.equal(
    decodeChangesCursor(STORY, PUBLICATION, page.nextCursor),
    docId(49),
  );
  // An empty delta is a real empty page, not a missing record.
  const empty = pageOf(scope, []);
  if (empty.state !== 'available') {
    assert.fail(`expected available page, got ${empty.state}`);
  }
  assert.equal(empty.changes.length, 0);
});

test('a missing role, a bad path or an oversize page is corrupt, never shortened', () => {
  const corrupt = {
    state: 'unavailable',
    publicationId: PUBLICATION,
    coverage: 'corrupt',
  };
  assert.deepEqual(pageOf(scope, [row(1, null)]), corrupt);
  assert.deepEqual(pageOf(scope, [{ ...row(1), afterPath: 'a\nb' }]), corrupt);
  assert.deepEqual(
    pageOf(scope, [{ ...row(1), afterPath: 'x'.repeat(321) }]),
    corrupt,
  );
  assert.deepEqual(pageOf(scope, [{ ...row(1), role: 'guess' }]), corrupt);
  const same = { ...row(1), beforeVersionId: id(1001), beforePath: 'p/1.md' };
  assert.deepEqual(pageOf(scope, [same]), corrupt);
});

test('a changes cursor must be exactly canonical and of this publication', () => {
  const good = encodeChangesCursor(STORY, PUBLICATION, docId(1));
  assert.equal(decodeChangesCursor(STORY, PUBLICATION, good), docId(1));
  const spaced = Buffer.from(
    JSON.stringify([STORY, PUBLICATION, docId(1)], null, 1),
  ).toString('base64url');
  for (const bad of [
    'junk',
    spaced,
    `${good}=`,
    encodeChangesCursor(id(9), PUBLICATION, docId(1)),
    encodeChangesCursor(STORY, id(9), docId(1)),
    encodeChangesCursor(STORY, PUBLICATION, 'not-a-uuid'),
  ]) {
    assert.equal(decodeChangesCursor(STORY, PUBLICATION, bad), undefined);
  }
});

test('publication changes read the two editions and audit the publication id', async () => {
  const { run, result } = publicationChanges([
    target,
    [[1]],
    [[1], [2]],
    [delta(1, null, [id(1), 'a.md'], null).slice(0, 5)],
    [[docId(1), id(1), 'passage']],
  ]);
  const read = requirePublicationChangesOk(await result);
  const publicationPage = requireAvailablePublicationPage(read.page);
  const firstChange = publicationPage.changes[0];
  assert.ok(firstChange);
  assert.equal(firstChange.role, 'passage');
  const audit = run.audits[0];
  assert.ok(audit);
  assert.deepEqual(audit.includes('publication-changes'), true);
  assert.ok(audit.includes(PUBLICATION));
  const versions = run.selects.at(-2);
  const roles = run.selects.at(-1);
  assert.ok(versions && roles);
  assert.ok(!/body|title|labels|sha256/.test(versions.sql));
  assert.ok(versions.params.includes(id(22)) && versions.params.includes(2));
  // One batched role lookup for the page, matched by publication and version.
  assert.match(roles.sql, /story_publication_document/);
  assert.ok(roles.params.includes(PUBLICATION) && roles.params.includes(id(1)));
});

test('a foreign publication is not found and a bad cursor is refused after association', async () => {
  const foreign = publicationChanges([[]]);
  assert.deepEqual(await foreign.result, { kind: 'not-found' });
  assert.equal(foreign.run.selects.length, 3);
  const bad = publicationChanges([target], 'junk');
  assert.deepEqual(await bad.result, { kind: 'invalid-cursor' });
  assert.equal(bad.run.selects.length, 3);
  assert.deepEqual(outcome(bad.run.audits[0]), ['invalid-cursor']);
});

test('inconsistent publication scope is audited corrupt without reading documents', async () => {
  for (const results of [
    [[[2, null, 2, 'generated', id(22)]]], // sequence 2 without a prior
    [target, []], // prior missing
    [target, [[3]]], // edition is not base + 1
    [target, [[1]], [[1]]], // an edition record is missing
    [[[1, id(31), 1, 'authored', id(22)]]], // sequence 1 with a prior
  ]) {
    const { run, result } = publicationChanges(results);
    const read = await result;
    assert.equal(read.kind, 'corrupt');
    assert.ok(run.audits[0]?.includes('corrupt'));
    assert.ok(
      !run.selects.some((s) => s.sql.includes('collection_document_version')),
    );
  }
});

test('an audit failure discloses no publication changes', async () => {
  const run = fakeDb([...authorized, target, [[1]], [[1], [2]], []], true);
  await assert.rejects(
    readPublicationChanges(run.db, cfg, actor, {
      ...base,
      publicationId: PUBLICATION,
    }),
    AuditUnavailable,
  );
});

test('expense cursor accepts only its own canonical encoding for this attempt', () => {
  const cursor = encodeExpenseCursor(STORY, ATTEMPT, 7);
  assert.equal(decodeExpenseCursor(STORY, ATTEMPT, cursor), 7);
  assert.equal(decodeExpenseCursor(id(9), ATTEMPT, cursor), undefined);
  assert.equal(decodeExpenseCursor(STORY, id(9), cursor), undefined);
  assert.equal(decodeExpenseCursor(STORY, ATTEMPT, `${cursor}=`), undefined);
  assert.equal(decodeExpenseCursor(STORY, ATTEMPT, 'not json'), undefined);
  assert.equal(decodeExpenseCursor(STORY, ATTEMPT, 'x'.repeat(513)), undefined);
  for (const bad of [0, -1, 1.5]) {
    const raw = Buffer.from(JSON.stringify([STORY, ATTEMPT, bad])).toString(
      'base64url',
    );
    assert.equal(decodeExpenseCursor(STORY, ATTEMPT, raw), undefined);
  }
});

/** Usage's view of the attempt's operation: one settled call and one still reserved. */
const usageAttempt = (n: number): AttemptView => ({
  ...attemptView(n === 1 ? 'settled' : 'reserved'),
  attemptId: id(100 + n),
  attemptKey: `dispatch-${String(n)}`,
  amountMicrousd: 500n,
  costUsd: n === 1 ? '0.000123' : null,
  costMicrousd: n === 1 ? 124n : null,
  measurements: n === 1 ? { input_tokens: 5, output_tokens: 6 } : null,
  settledBy: n === 1 ? 'runtime' : null,
});
const usageOperation = (
  attempts: readonly AttemptView[],
  over: Partial<OperationView> = {},
): OperationView => ({
  operationId: id(99),
  taskKey: `story-play/${ATTEMPT}`,
  mode: 'scripted',
  accountId: id(98),
  actorId: 'user',
  purpose: 'opening',
  storyId: STORY,
  execution: null,
  capMicrousd: 1000n,
  maxAttempts: 60,
  deadline: NOW,
  openedAt: NOW,
  closedAt: null,
  outcome: null,
  settledUsd: '0.000123',
  settledMicrousd: 124n,
  reservedMicrousd: 500n,
  unreservedMicrousd: 376n,
  heldMicrousd: 500n,
  attempts,
  ...over,
});
const stepFor = (n: number, key = `dispatch-${String(n)}`) => ({
  stepId: id(200 + n),
  logicalAttemptId: `logical-${String(n)}`,
  ordinal: BigInt(n),
  physicalDispatchKey: key,
});
const expenseScope = {
  storyId: STORY,
  attemptId: ATTEMPT,
  observedAt: new Date(NOW),
};

test('expense page maps Usage facts and shows no step as null', () => {
  const page = expensePageOf(
    expenseScope,
    usageOperation([usageAttempt(1), usageAttempt(2)]),
    0,
    new Map([[id(101), stepFor(1)]]),
  );
  if (page.state !== 'available') {
    assert.fail(`expected available expense page, got ${page.state}`);
  }
  assert.equal(page.disposition, 'pending');
  assert.equal(page.closedToNew, false);
  assert.equal(page.bookedUsd, '0.000123');
  assert.equal(page.capMicrousd, '1000');
  assert.deepEqual(page.states, {
    reserved: 1,
    dispatch_committed: 0,
    uncertain: 0,
    settled: 1,
    released: 0,
  });
  assert.deepEqual(page.inputTokens, {
    measured: 5,
    known: 1,
    unknown: 0,
    notFinal: 1,
  });
  assert.deepEqual(page.outputTokens, {
    measured: 6,
    known: 1,
    unknown: 0,
    notFinal: 1,
  });
  assert.deepEqual(page.allowance, { status: 'not-recorded' });
  const firstUsageRow = page.rows[0];
  const secondUsageRow = page.rows[1];
  assert.ok(firstUsageRow && secondUsageRow);
  assert.deepEqual(firstUsageRow.step, {
    stepId: id(201),
    logicalAttemptId: 'logical-1',
    ordinal: 1,
  });
  assert.deepEqual(firstUsageRow.final, {
    source: 'runtime',
    inputTokens: 5,
    outputTokens: 6,
  });
  assert.equal(secondUsageRow.step, null);
  assert.equal(secondUsageRow.final, null);
  assert.equal(firstUsageRow.usageOrdinal, 1);
  assert.equal(page.nextCursor, null);
  assert.ok(!JSON.stringify(page).includes(id(101)));
  assert.ok(!JSON.stringify(page).includes('dispatch-1'));
});

test('expense page shows an authorized call as possibly sent and an unknown outcome as uncertain', () => {
  const page = expensePageOf(
    expenseScope,
    usageOperation([
      attemptView('authorized'),
      attemptView('authorized', ['unknown_outcome']),
      attemptView('settled', ['amount_conflict']),
    ]),
    0,
    new Map(),
  );
  if (page.state !== 'available') {
    assert.fail(`expected available expense page, got ${page.state}`);
  }
  assert.deepEqual(
    page.rows.map((row) => [row.state, row.disposition, row.held]),
    [
      ['dispatch_committed', 'pending', false],
      ['uncertain', 'uncertain', true],
      ['settled', 'conflict', true],
    ],
  );
  assert.equal(page.disposition, 'conflict');
  assert.equal(page.held, true);
});

test('expense page pages by Usage ordinal and is corrupt for a mismatched step or an unknown state', () => {
  const many = Array.from({ length: 51 }, (_, i) => usageAttempt(i + 1));
  const first = expensePageOf(expenseScope, usageOperation(many), 0, new Map());
  if (first.state !== 'available') {
    assert.fail(`expected available expense page, got ${first.state}`);
  }
  assert.equal(first.rows.length, 50);
  assert.equal(decodeExpenseCursor(STORY, ATTEMPT, first.nextCursor ?? ''), 50);
  const second = expensePageOf(
    expenseScope,
    usageOperation(many),
    50,
    new Map(),
  );
  if (second.state !== 'available') {
    assert.fail(`expected available expense page, got ${second.state}`);
  }
  assert.deepEqual(
    second.rows.map((row) => row.usageOrdinal),
    [51],
  );
  assert.equal(second.nextCursor, null);

  const corrupt = (page: unknown) => {
    assert.ok(typeof page === 'object' && page !== null);
    assert.equal('state' in page ? page.state : undefined, 'unavailable');
    assert.equal('coverage' in page ? page.coverage : undefined, 'corrupt');
  };
  corrupt(
    expensePageOf(
      expenseScope,
      usageOperation([usageAttempt(1)]),
      0,
      new Map([[id(101), stepFor(1, 'other')]]),
    ),
  );
  // An attempt state outside Usage's `AttemptView` union is deliberately invalid input to the
  // typed read, so it goes around the signature: the page contract is `unavailable`/`corrupt`.
  const oddArguments: unknown[] = [
    expenseScope,
    {
      ...usageOperation([]),
      attempts: [{ ...usageAttempt(1), state: 'odd' }],
    },
    0,
    new Map(),
  ];
  corrupt(Reflect.apply(expensePageOf, undefined, oddArguments));
});

test('expense page keeps a wide exact decimal and refuses invalid decimal syntax or bounds', () => {
  const wide = `${'9'.repeat(53)}.${'1'.repeat(50)}`;
  const page = expensePageOf(
    expenseScope,
    usageOperation([], {
      settledUsd: wide,
      capMicrousd: BigInt('7'.repeat(60)),
    }),
    0,
    new Map(),
  );
  if (page.state !== 'available') {
    assert.fail(`expected available expense page, got ${page.state}`);
  }
  assert.equal(page.bookedUsd, wide);
  assert.equal(page.capMicrousd, '7'.repeat(60));
  for (const settledUsd of [
    '1e-7',
    '-1',
    '01',
    '1.',
    '.5',
    '0x1',
    ` 1`,
    '9'.repeat(54),
    `0.${'1'.repeat(51)}`,
  ]) {
    const refused = expensePageOf(
      expenseScope,
      usageOperation([], { settledUsd }),
      0,
      new Map(),
    );
    assert.equal(refused.state, 'unavailable', settledUsd);
  }
  const tooWideMicro = expensePageOf(
    expenseScope,
    usageOperation([], { capMicrousd: BigInt('7'.repeat(61)) }),
    0,
    new Map(),
  );
  assert.equal(tooWideMicro.state, 'unavailable');
});
