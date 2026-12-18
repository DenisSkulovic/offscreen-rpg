// WVW-09 T01 joint provider-free qualification (Scenarios A and B and the CHANGE assertions).
// One disposable PostgreSQL cluster (DB_TEST_ADMIN_URL), serial, no egress: a fetch guard fails any
// test in which a step reached a provider or the network. The scripted model acts only through
// `runWriterTurn` and the real bindings; admissions are seeded (the funded commands have their own
// suites) and publications go through the internal bodies by relative import (PD-2). Nothing is activated.
// Tests share the Scenario A story and run in file order.
import { z } from 'zod';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { Client } from 'pg';
import { AuthorityDenied } from '@offscreen/stories';
import { publishSkill, skillSourceFor } from '@offscreen/storyteller';
import { eraseContent } from '../../../src/legacy/content/erase.js';
import { resolveWorkingEffect } from '../../../src/legacy/workspace/resolve.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import {
  preparedRelease,
  THREE_INTENTIONS,
} from '../../fixtures/prepared-release.js';
import {
  call,
  competingEdition,
  composeFor,
  egressCalls,
  injectWrite,
  installFetchGuard,
  lastOutcome,
  preparePublication,
  profileWithSkills,
  proposals,
  commitPreparedOpening,
  publishSealed,
  readArchiveDocument,
  readArchiveDocuments,
  readDocumentHistory,
  storyCollectionId,
  removeFetchGuard,
  runScripted,
  startAttempt,
  type StartedAttempt,
  type ToolResult,
} from '../../fixtures/scripted-writer.js';
import {
  addMember,
  alice,
  bob,
  carol,
  key,
  newBaseCollection,
  queryOne,
  queryRows,
  seedNextAdmission,
  seedStory,
  withMigrator,
} from '../../fixtures/rows.js';
import { listPublications } from '../../../src/legacy/reads/publications.js';
import { insertAdmission } from '../../fixtures/publication.js';

let fx: StoryPlayFixture;
let admin: Client;

before(async () => {
  fx = await provision();
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  await admin.end().catch(() => undefined);
  await fx.cleanup();
});
beforeEach(() => {
  installFetchGuard();
});
afterEach(() => {
  const calls = egressCalls();
  removeFetchGuard();
  assert.deepEqual(calls, [], 'a step attempted a provider or network call');
});

interface PublicationRow extends Record<string, unknown> {
  id: string;
  sequence: number;
  kind: string;
  provenance: string;
  passage_ordinal: number | null;
  attempt_id: string | null;
  admission_id: string;
  prior_publication_id: string | null;
  offered_intentions: unknown;
  collection_edition: number;
}

interface AdmissionOpeningPolicyRow extends Record<string, unknown> {
  purpose: string;
  base_sequence: number;
  base_kind: string | null;
  opening_policy: string | null;
}

interface AdmissionBaseRow extends Record<string, unknown> {
  purpose: string;
  base_sequence: number;
  base_kind: string | null;
}

type AdmissionContinuationRow = AdmissionBaseRow & {
  chosen_option_ordinal: number;
};

interface PathRow extends Record<string, unknown> {
  path: string;
}
interface DocumentIdRow extends Record<string, unknown> {
  document_id: string;
}
interface DocVersionRow extends Record<string, unknown> {
  document_id: string;
  version_id: string;
}

interface RetainedDraftRow extends Record<string, unknown> {
  id: string;
  path: string;
  created_at_sequence: number;
  released_at_sequence: number | null;
}

interface ServedObservationRow extends Record<string, unknown> {
  scope: string;
  document_id: string;
}

interface ToolEffectCensusRow extends Record<string, unknown> {
  effect_key: string;
  tool_name: string;
  status: string;
  receipt_ref: string | null;
  result_digest: string | null;
  served_observations: ServedObservationRow[] | null;
}

interface CountRow extends Record<string, unknown> {
  n: number;
}
interface IdRow extends Record<string, unknown> {
  id: string;
}
interface ConstraintNameRow extends Record<string, unknown> {
  conname: string;
}

interface PreparedReleaseRelRow extends Record<string, unknown> {
  prepared_release_key: string;
  prepared_release_version: string;
  prepared_release_digest: string;
}

interface AtHandRow extends Record<string, unknown> {
  sequence: number;
  ordinal: number;
  scope: string;
  document_id: string;
}

interface RevisionSeqRow extends Record<string, unknown> {
  s: number;
}
interface ContentDigestRow extends Record<string, unknown> {
  content_digest: string;
}
interface ErasedAtRow extends Record<string, unknown> {
  erased_at: Date | null;
}
interface ReceiptIntentRow extends Record<string, unknown> {
  intent_sha256: string;
}
interface DraftReleasedRow extends Record<string, unknown> {
  released_at_sequence: number | null;
}

type ArchiveDocumentsOk = Extract<
  Awaited<ReturnType<typeof readArchiveDocuments>>,
  { kind: 'ok' }
>;

function requireArchiveOk(
  listed: Awaited<ReturnType<typeof readArchiveDocuments>>,
): ArchiveDocumentsOk {
  if (listed.kind !== 'ok') {
    assert.fail(`expected archive ok, got ${listed.kind}`);
  }
  return listed;
}

const q = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => queryRows<T>(admin, text, params);

const sealedSummary = (r: { outcome: { code: string } }) =>
  JSON.stringify(r.outcome);
const mdSkill = (name: string) =>
  `---\nname: ${name}\ndescription: Craft guidance for ${name}.\n---\nWrite with restraint.\n`;

/** A tiny read-only SkillSource over a file map (the storyteller fixture is not importable across packages). */
function memorySource(files: Record<string, string>) {
  const paths = Object.keys(files);
  const stat = (path: string, type: 'file' | 'directory') => ({
    name: path.split('/').at(-1) ?? '',
    type,
    size: type === 'file' ? Buffer.byteLength(files[path] ?? '') : 0,
    createdAt: new Date(0),
    modifiedAt: new Date(0),
  });
  const isDir = (p: string) => paths.some((x) => x.startsWith(`${p}/`));
  return {
    exists: (p: string) => Promise.resolve(p in files || isDir(p)),
    stat: (p: string) =>
      Promise.resolve(stat(p, p in files ? 'file' : 'directory')),
    readFile: (p: string) => {
      if (files[p] === undefined) {
        return Promise.reject(new Error(`ENOENT ${p}`));
      }
      return Promise.resolve(files[p]);
    },
    readdir: (p: string) => {
      const names = new Map<string, 'file' | 'directory'>();
      for (const x of paths) {
        if (!x.startsWith(`${p}/`)) {
          continue;
        }
        const rest = x.slice(p.length + 1);
        const seg = rest.split('/')[0];
        assert.ok(seg !== undefined);
        names.set(seg, rest.includes('/') ? 'directory' : 'file');
      }
      return Promise.resolve(
        [...names].map(([name, type]) => ({ name, type })),
      );
    },
    realpath: (p: string) => Promise.resolve(p),
  };
}

/** The publication at `index`; the test names the position it expects to exist. */
function pubAt<T>(rows: readonly T[], index: number): T {
  const row = rows[index];
  assert.ok(row !== undefined, `publication at index ${String(index)}`);
  return row;
}
const pubs = (storyId: string) =>
  q<PublicationRow>(
    `select id, sequence, kind, provenance, passage_ordinal, attempt_id, admission_id,
            prior_publication_id, offered_intentions, collection_edition
       from story_publication where story_id = $1 order by sequence`,
    [storyId],
  );
const statusOf = async (attemptId: string) =>
  (
    await queryOne<{ status: string }>(
      admin,
      'select status from story_play_attempt where id = $1',
      [attemptId],
    )
  ).status;

type ToolInput = Exclude<Parameters<typeof call>[2], undefined>;
const submit = (id: string, input: ToolInput) =>
  call(id, 'submit_proposal', input);
const opening = (text: string, extra: Record<string, ToolInput> = {}) => ({
  passage: { kind: 'direct', text },
  changes: [],
  offeredIntentions: THREE_INTENTIONS.map((i) => ({ ...i })),
  privateRetain: [],
  releaseDrafts: [],
  ...extra,
});

// ---- effect census -------------------------------------------------------------------------
const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');
const MUTATIONS = new Set([
  'write_file',
  'edit_file',
  'delete',
  'move_file',
  'discard_change',
  'submit_proposal',
]);
const BODYLESS = new Set(['list_files', 'list_changes', 'document_history']);

/** The observation scope a `read_file` of this path serves. */
const scopeOf = (path: string): string => {
  if (path.startsWith('/story/')) {
    return 'working:candidate';
  }
  if (path.startsWith('/scratch/')) {
    return 'working:scratch';
  }
  if (path.startsWith('/drafts/')) {
    return 'draft';
  }
  return `adoption:${loreOf().collectionId}@${String(loreOf().edition)}`;
};

/**
 * One row per invoked operation and none for the rest: skill tools, input refused before the
 * operation, and calls of a batch the turn did not invoke (which never reach `results`).
 */
async function census(
  started: StartedAttempt,
  results: readonly ToolResult[],
): Promise<void> {
  const rows = await q<ToolEffectCensusRow>(
    `select effect_key, tool_name, status, receipt_ref, result_digest, served_observations
       from story_play_tool_effect where attempt_id = $1 and effect_key not like 'inject-%'`,
    [started.attemptId],
  );
  const byKey = new Map(rows.map((r) => [r.effect_key, r]));
  let expected = 0;
  for (const { name, effectKey, input, outcome } of results) {
    const what = `${name} ${effectKey}`;
    const unrecorded =
      name.startsWith('skill') ||
      (outcome.kind === 'recoverable' && outcome.code === 'invalid-input');
    const row = byKey.get(effectKey);
    if (unrecorded) {
      assert.equal(row, undefined, what);
      continue;
    }
    expected += 1;
    assert.ok(row, what);
    assert.deepEqual([row.tool_name, row.status], [name, outcome.kind], what);
    const applied = outcome.kind === 'ok' && MUTATIONS.has(name);
    assert.equal(row.receipt_ref, applied ? effectKey : null, what);
    if (outcome.kind !== 'ok' || MUTATIONS.has(name)) {
      assert.equal(row.served_observations, null, what);
      if (outcome.kind !== 'ok') {
        assert.equal(row.result_digest, null, what);
      } else if (name === 'write_file') {
        assert.equal(
          row.result_digest,
          sha256(z.object({ content: z.string() }).parse(input).content),
          what,
        );
      } else if (name === 'submit_proposal') {
        assert.equal(
          row.result_digest,
          z.object({ sealed: z.string() }).parse(outcome.output).sealed,
          what,
        );
      }
      continue;
    }
    assert.equal(
      row.result_digest,
      sha256(JSON.stringify(outcome.output)),
      what,
    );
    const served = row.served_observations ?? [];
    if (name === 'read_file') {
      assert.deepEqual(
        served.map((o) => o.scope),
        [scopeOf(z.object({ path: z.string() }).parse(input).path)],
        what,
      );
    } else if (BODYLESS.has(name)) {
      assert.deepEqual(served, [], what);
    } else if (name === 'grep') {
      assert.ok(
        served.every((o) => o.scope === scopeOf('/reference/')),
        what,
      );
    }
  }
  assert.equal(rows.length, expected, 'no row beyond the invoked operations');
}

// ---- shared Scenario A state ---------------------------------------------------------------
interface ScenarioA {
  storyId: string;
  admissionId: string;
  foundationId: string;
  passageIds: string[];
  draftId: string;
  attempts: StartedAttempt[];
  lore?: Awaited<ReturnType<typeof newBaseCollection>>;
}
const A: ScenarioA = {
  storyId: '',
  admissionId: '',
  foundationId: '',
  passageIds: [],
  draftId: '',
  attempts: [],
};
const loreOf = () => {
  assert.ok(A.lore);
  return A.lore;
};

test('Scenario A / initialization: scripted model researches, writes, seals; the foundation publishes at sequence 1', async () => {
  const lore = await newBaseCollection(fx.runtime, alice.userId, {
    'lore/rivers.md': 'The river Alder runs north.\n',
    'lore/hills.md': 'Hills above the Alder.\n',
  });
  A.lore = lore;
  const skill = await publishSkill(
    fx.runtime,
    memorySource({ 'pacing/SKILL.md': mdSkill('pacing') }),
    'pacing',
  );
  assert.equal(skill.status, 'published');
  const pin = await profileWithSkills(
    fx.runtime,
    alice.userId,
    [skill.skillVersionId],
    key(),
  );
  const launched = await seedStory(fx, {
    pin,
    openingPolicy: 'hold',
    references: [{ collectionId: lore.collectionId, edition: lore.edition }],
  });
  A.storyId = launched.storyId;
  A.admissionId = launched.admissionId;
  const admission = await queryOne<AdmissionOpeningPolicyRow>(
    admin,
    'select purpose, base_sequence, base_kind, opening_policy from story_play_admission where id = $1',
    [launched.admissionId],
  );
  assert.equal(admission.purpose, 'initialization');
  assert.equal(admission.base_sequence, 0);
  assert.equal(admission.base_kind, null);
  assert.equal(admission.opening_policy, 'hold');

  const started = await startAttempt(fx, launched);
  A.attempts = [started];
  const mission = await composeFor(fx.runtime, started, {
    references: [
      {
        alias: 'lore',
        edition: { collectionId: lore.collectionId, edition: lore.edition },
        authorizeAlias: () => Promise.resolve(undefined),
      },
    ],
    skillSource: await skillSourceFor(fx.runtime, [skill.skillVersionId]),
  });
  const skillTool = mission.definition.tools.find((t) =>
    t.name.includes('skill'),
  )?.name;
  assert.ok(skillTool, 'the skill tool is bound');

  const run = await runScripted(mission, [
    () =>
      proposals(
        call('c1', 'list_files', { path: '/reference/lore' }),
        call('c2', 'grep', { pattern: 'Alder', path: '/reference/lore' }),
        call('c2b', 'read_file', { path: '/reference/lore/lore/rivers.md' }),
      ),
    () => proposals(call('c3', skillTool, { name: 'pacing' })),
    () =>
      proposals(
        call('c4', 'write_file', {
          path: '/story/characters/a.md',
          content: 'Ada, the ferrywoman.\n',
        }),
        call('c5', 'write_file', {
          path: '/story/places/b.md',
          content: 'The Alder ferry landing.\n',
        }),
        call('c6', 'write_file', {
          path: '/story/plans/c.md',
          content: 'Plan: the flood.\n',
        }),
        call('c7', 'write_file', {
          path: '/scratch/idea.md',
          content: 'Maybe the flood comes early.\n',
        }),
      ),
    () =>
      proposals(
        submit('c8', {
          changes: [
            { path: '/story/characters/a.md' },
            { path: '/story/places/b.md' },
            { path: '/story/plans/c.md' },
          ],
          privateRetain: ['/scratch/idea.md'],
          releaseDrafts: [],
        }),
      ),
  ]);
  assert.equal(run.outcome.code, 'ok', sealedSummary(run));
  assert.equal(
    run.generateCalls,
    4,
    'no generateStep after the successful submission',
  );
  assert.equal(lastOutcome(run.results, 'submit_proposal')?.kind, 'ok');
  assert.equal(lastOutcome(run.results, 'grep')?.kind, 'ok');
  assert.equal(await statusOf(started.attemptId), 'sealed');
  await census(started, run.results);

  await publishSealed(fx.runtime, started);
  const [first, ...rest] = await pubs(launched.storyId);
  assert.equal(rest.length, 0);
  assert.ok(first);
  const foundation = first;
  assert.deepEqual(
    [
      foundation.sequence,
      foundation.kind,
      foundation.provenance,
      foundation.passage_ordinal,
      foundation.offered_intentions,
    ],
    [1, 'foundation', 'generated', null, null],
  );
  assert.equal(foundation.attempt_id, started.attemptId);
  A.foundationId = foundation.id;
  assert.equal(await statusOf(started.attemptId), 'published');

  // CAM-Q1: only the selected files are in the edition; scratch is not; the private file is a draft.
  const docs = await q<PathRow>(
    `select d.path from story_publication_document pd
       join collection_document_version d on d.version_id = pd.version_id
      where pd.publication_id = $1 order by d.path`,
    [foundation.id],
  );
  assert.deepEqual(
    docs.map((d) => d.path),
    ['characters/a.md', 'places/b.md', 'plans/c.md'],
  );
  const drafts = await q<RetainedDraftRow>(
    'select id, path, created_at_sequence, released_at_sequence from story_retained_draft where story_id = $1',
    [launched.storyId],
  );
  assert.equal(drafts.length, 1);
  const draft0 = drafts[0];
  assert.ok(draft0);
  assert.equal(draft0.released_at_sequence, null);
  assert.equal(draft0.created_at_sequence, 1);
  A.draftId = draft0.id;
  // A retry of the settled attempt is fenced: the executor is no longer admitted.
  const late = await mission.bindings.invoke(
    'write_file',
    { path: '/story/characters/late.md', content: 'late' },
    { effectKey: 'late-1', signal: new AbortController().signal },
  );
  assert.notEqual(late.outcome.kind, 'ok');
});

test('Scenario A / opening: passage ordinal 1 publishes at sequence 2', async () => {
  const opened = await seedNextAdmission(fx, A.storyId);
  const row = await queryOne<AdmissionBaseRow>(
    admin,
    'select purpose, base_sequence, base_kind from story_play_admission where id = $1',
    [opened.admissionId],
  );
  assert.deepEqual(
    [row.purpose, row.base_sequence, row.base_kind],
    ['opening', 1, 'foundation'],
  );
  const started = await startAttempt(fx, opened);
  A.attempts.push(started);
  const mission = await composeFor(fx.runtime, started);
  const run = await runScripted(mission, [
    () =>
      proposals(
        call('o1', 'write_file', {
          path: '/story/passages/p1.md',
          content: 'Dawn over the ferry landing.\n',
        }),
      ),
    () =>
      proposals(
        submit('o2', {
          passage: { kind: 'selected-file', path: '/story/passages/p1.md' },
          changes: [],
          offeredIntentions: THREE_INTENTIONS.map((i) => ({ ...i })),
          privateRetain: [],
          releaseDrafts: [],
        }),
      ),
  ]);
  assert.equal(run.outcome.code, 'ok', sealedSummary(run));
  await census(started, run.results);
  await publishSealed(fx.runtime, started);
  const all = await pubs(A.storyId);
  assert.equal(all.length, 2);
  const p = pubAt(all, 1);
  assert.deepEqual(
    [p.sequence, p.kind, p.passage_ordinal, p.provenance],
    [2, 'passage', 1, 'generated'],
  );
  assert.equal(p.prior_publication_id, A.foundationId);
  assert.ok(Array.isArray(p.offered_intentions));
  assert.equal(p.offered_intentions.length, 3);
  A.passageIds = [p.id];
});

test('Scenario A / continuation 1: stale-read protection after a concurrent write, rename keeps the document id; sequence 3, ordinal 2', async () => {
  const beforeRows = await q<DocumentIdRow>(
    `select d.document_id from story_publication_document pd join collection_document_version d on d.version_id = pd.version_id where pd.publication_id = $1 and d.path = 'places/b.md'`,
    [A.foundationId],
  );
  assert.equal(beforeRows.length, 1);
  const beforeRow = beforeRows[0];
  assert.ok(beforeRow);
  const before = beforeRow.document_id;
  assert.equal(typeof before, 'string');
  assert.ok(before.length > 0);
  const chosen = await seedNextAdmission(fx, A.storyId, 1);
  const adm = await queryOne<AdmissionContinuationRow>(
    admin,
    'select purpose, base_sequence, base_kind, chosen_option_ordinal from story_play_admission where id = $1',
    [chosen.admissionId],
  );
  assert.deepEqual(
    [adm.purpose, adm.base_sequence, adm.base_kind, adm.chosen_option_ordinal],
    ['continuation', 2, 'passage', 1],
  );
  const started = await startAttempt(fx, chosen);
  A.attempts.push(started);
  const mission = await composeFor(fx.runtime, started);
  let injected = false;
  const run = await runScripted(
    mission,
    [
      () =>
        proposals(call('k1', 'read_file', { path: '/story/characters/a.md' })),
      () =>
        proposals(
          call('k2', 'edit_file', {
            path: '/story/characters/a.md',
            old_string: 'ferrywoman',
            new_string: 'ferry-keeper',
          }),
        ),
      () =>
        proposals(call('k3', 'read_file', { path: '/story/characters/a.md' })),
      (prior) => {
        // Stale-read protection at the bound-tool boundary: the injected write is refused
        // before writeFile, as read-required. The retry edits the re-read text.
        const refused = prior.find((r) => r.name === 'edit_file')?.outcome;
        assert.equal(refused?.kind, 'recoverable');
        assert.equal((refused as { code?: string }).code, 'read-required');
        return proposals(
          call('k4', 'edit_file', {
            path: '/story/characters/a.md',
            old_string: 'ferrywoman',
            new_string: 'ferry-keeper',
          }),
        );
      },
      () =>
        proposals(
          call('k5', 'move_file', {
            from: '/story/places/b.md',
            to: '/story/places/landing.md',
          }),
          call('k6', 'write_file', {
            path: '/story/passages/p2.md',
            content: 'Ada pushes off.\n',
          }),
        ),
      () =>
        proposals(
          submit('k7', {
            passage: { kind: 'selected-file', path: '/story/passages/p2.md' },
            changes: [
              { path: '/story/characters/a.md' },
              { path: '/story/places/landing.md' },
            ],
            offeredIntentions: THREE_INTENTIONS.map((i) => ({ ...i })),
            privateRetain: [],
            releaseDrafts: [],
          }),
        ),
    ],
    {
      beforeInvoke: async (name) => {
        if (name === 'edit_file' && !injected) {
          injected = true;
          await injectWrite(
            fx.runtime,
            started,
            '/story/characters/a.md',
            'Ada, the ferrywoman, waits.\n',
          );
        }
      },
    },
  );
  assert.equal(run.outcome.code, 'ok', sealedSummary(run));
  const edits = run.results.filter((r) => r.name === 'edit_file');
  assert.equal(edits.length, 2);
  const edit0 = edits[0];
  assert.ok(edit0);
  assert.equal(edit0.outcome.kind, 'recoverable');
  assert.equal((edit0.outcome as { code?: string }).code, 'read-required');
  const reread = run.results.filter(
    (r) =>
      r.name === 'read_file' &&
      z.object({ path: z.string().optional() }).safeParse(r.input).data
        ?.path === '/story/characters/a.md',
  );
  assert.equal(
    reread[1]?.outcome.kind,
    'ok',
    'the refused edit is followed by a successful reread',
  );
  const edit1 = edits[1];
  assert.ok(edit1);
  assert.equal(
    edit1.outcome.kind,
    'ok',
    'the edit after the reread is applied',
  );
  await census(started, run.results);
  await publishSealed(fx.runtime, started);
  const all = await pubs(A.storyId);
  const p = pubAt(all, 2);
  assert.deepEqual([p.sequence, p.passage_ordinal], [3, 2]);
  A.passageIds.push(p.id);
  const afterRows = await q<DocumentIdRow>(
    `select d.document_id from story_publication_document pd join collection_document_version d on d.version_id = pd.version_id where pd.publication_id = $1 and d.path = 'places/landing.md'`,
    [p.id],
  );
  assert.equal(afterRows.length, 1);
  const afterRow = afterRows[0];
  assert.ok(afterRow);
  const after = afterRow.document_id;
  assert.equal(typeof after, 'string');
  assert.ok(after.length > 0);
  assert.equal(after, before, 'a rename keeps the document id');
});

test('Scenario A / continuation 2: draft read, published-passage refusal, recoverable refusals, mixed batch executes nothing; sequence 4', async () => {
  const chosen = await seedNextAdmission(fx, A.storyId, 0);
  const started = await startAttempt(fx, chosen);
  A.attempts.push(started);
  const mission = await composeFor(fx.runtime, started);
  const draftPath = '/drafts/scratch/idea.md';
  const researched = await queryOne<DocumentIdRow>(
    admin,
    `select d.document_id from story_publication_document pd join collection_document_version d on d.version_id = pd.version_id
      where pd.publication_id = $1 and d.path = 'characters/a.md'`,
    [A.foundationId],
  );
  const run = await runScripted(mission, [
    () =>
      proposals(
        call('d1', 'read_file', { path: draftPath }),
        call('d2', 'read_file', { path: '/story/passages/p1.md' }),
        call('d9', 'search_documents', { query: 'ferry' }),
        call('d10', 'document_history', { documentId: researched.document_id }),
      ),
    (prior) => {
      const read = prior[0]?.outcome;
      assert.equal(read?.kind, 'ok');
      assert.match(JSON.stringify(read), /Maybe the flood comes early\./);
      return proposals(
        call('d3', 'write_file', {
          path: '/story/plans/flood.md',
          content: 'Maybe the flood comes early.\n',
        }),
        call('d4', 'edit_file', {
          path: '/story/passages/p1.md',
          old_string: 'Dawn',
          new_string: 'Dusk',
        }),
      );
    },
    () =>
      proposals(
        submit('d5', {
          ...opening('The water rises.', {
            changes: [
              { path: '/story/plans/flood.md' },
              { path: '/scratch/idea.md' },
            ],
          }),
        }),
      ),
    () =>
      proposals(
        submit(
          'd6',
          opening('The water rises.', {
            changes: [{ path: '/story/plans/flood.md' }],
          }),
        ),
        call('d7', 'write_file', {
          path: '/story/plans/never.md',
          content: 'x',
        }),
      ),
    () =>
      proposals(
        submit(
          'd8',
          opening('The water rises.', {
            changes: [{ path: '/story/plans/flood.md' }],
            releaseDrafts: [A.draftId],
          }),
        ),
      ),
  ]);
  assert.equal(run.outcome.code, 'ok', sealedSummary(run));
  assert.equal(
    run.generateCalls,
    5,
    'no generateStep after the successful submission',
  );
  const editFile = run.results.find((r) => r.name === 'edit_file');
  assert.ok(editFile);
  const edit = editFile.outcome;
  assert.deepEqual(
    [edit.kind, 'code' in edit ? edit.code : undefined],
    ['recoverable', 'published-passage'],
  );
  const subs = run.results.filter((r) => r.name === 'submit_proposal');
  const sub0 = subs[0];
  assert.ok(sub0);
  assert.equal(
    sub0.outcome.kind,
    'recoverable',
    'a scratch path in the proposal is a recoverable refusal',
  );
  const subLast = subs.at(-1);
  assert.ok(subLast);
  assert.equal(subLast.outcome.kind, 'ok');
  // the mixed batch is submission-not-alone and nothing in it executed
  assert.equal(
    run.results.filter((r) => r.name === 'submit_proposal').length,
    2,
  );
  assert.equal(
    await q<Record<string, unknown>>(
      `select 1 from working_file where working_set_id = $1 and path like '%never.md'`,
      [started.setId],
    ).then((r) => r.length),
    0,
  );
  assert.equal(await statusOf(started.attemptId), 'sealed');
  assert.equal(lastOutcome(run.results, 'search_documents')?.kind, 'ok');
  assert.equal(lastOutcome(run.results, 'document_history')?.kind, 'ok');
  await census(started, run.results);
  const late = await mission.bindings.invoke(
    'write_file',
    { path: '/story/plans/late.md', content: 'x' },
    { effectKey: 'late-2', signal: new AbortController().signal },
  );
  assert.notEqual(late.outcome.kind, 'ok', 'a later provider write is fenced');
  await publishSealed(fx.runtime, started);
  const p = pubAt(await pubs(A.storyId), 3);
  assert.deepEqual([p.sequence, p.passage_ordinal], [4, 3]);
  A.passageIds.push(p.id);
  const draft = await queryOne<DraftReleasedRow>(
    admin,
    'select released_at_sequence from story_retained_draft where id = $1',
    [A.draftId],
  );
  assert.equal(draft.released_at_sequence, 4);
});

test('Scenario A / continuation 3: remove and recreate a path, discard, lost seal acknowledgement, publication replay; sequence 5', async () => {
  const chosen = await seedNextAdmission(fx, A.storyId, 2);
  const started = await startAttempt(fx, chosen);
  A.attempts.push(started);
  const mission = await composeFor(fx.runtime, started);
  const run = await runScripted(mission, [
    () =>
      proposals(
        call('r1', 'delete', { path: '/story/plans/c.md' }),
        call('r2', 'write_file', {
          path: '/story/plans/c.md',
          content: 'Plan: the new flood.\n',
        }),
        call('r3', 'write_file', {
          path: '/story/places/extra.md',
          content: 'unused\n',
        }),
      ),
    () =>
      proposals(
        call('r4', 'discard_change', { path: '/story/places/extra.md' }),
        call('r5', 'list_changes', {}),
      ),
    () =>
      proposals(
        submit('r6', {
          ...opening('The ferry leaves.', {
            changes: [
              { removed: '/story/plans/c.md' },
              { path: '/story/plans/c.md' },
            ],
          }),
        }),
      ),
  ]);
  assert.equal(run.outcome.code, 'ok', sealedSummary(run));
  await census(started, run.results);
  // lost acknowledgement: the seal committed; resolve the effect by key
  const submitCall = run.results.find((r) => r.name === 'submit_proposal');
  assert.ok(submitCall);
  const receipt = await queryOne<ReceiptIntentRow>(
    admin,
    `select r.intent_sha256 from working_receipt r where r.working_set_id = $1 and r.effect_key = $2`,
    [started.setId, submitCall.effectKey],
  );
  const resolved = await resolveWorkingEffect(fx.runtime, {
    attemptId: started.attemptId,
    executorRef: started.executorRef,
    userId: started.userId,
    effectKey: submitCall.effectKey,
    intentSha256: receipt.intent_sha256,
  });
  assert.equal(resolved.kind, 'stored');
  const prepared = await preparePublication(fx.runtime, {
    attemptId: started.attemptId,
    userId: started.userId,
  });
  const first = await publishSealed(fx.runtime, started, prepared);
  const latestPub = (await pubs(A.storyId)).at(-1);
  assert.ok(latestPub);
  await competingEdition(fx.runtime, started, latestPub.collection_edition);
  const replay = await publishSealed(fx.runtime, started, prepared);
  assert.equal(replay.publicationId, first.publicationId);
  assert.equal(replay.sequence, first.sequence);
  assert.equal(first.replayed, false);
  assert.equal(replay.replayed, true);
  const all = await pubs(A.storyId);
  assert.equal(all.length, 5);
  assert.deepEqual(
    [pubAt(all, 4).sequence, pubAt(all, 4).passage_ordinal],
    [5, 4],
  );
  A.passageIds.push(pubAt(all, 4).id);
  const created = await q<DocumentIdRow>(
    `select d.document_id from story_publication_document pd join collection_document_version d on d.version_id = pd.version_id where pd.publication_id = $1 and d.path = 'plans/c.md'`,
    [pubAt(all, 4).id],
  );
  const original = await q<DocumentIdRow>(
    `select d.document_id from story_publication_document pd join collection_document_version d on d.version_id = pd.version_id where pd.publication_id = $1 and d.path = 'plans/c.md'`,
    [pubAt(all, 0).id],
  );
  assert.equal(original.length, 1);
  const originalRow = original[0];
  assert.ok(originalRow);
  const originalId = originalRow.document_id;
  assert.equal(typeof originalId, 'string');
  assert.ok(originalId.length > 0);
  assert.ok(created.length > 0);
  assert.ok(
    created.every(
      (row) =>
        typeof row.document_id === 'string' && row.document_id.length > 0,
    ),
  );
  const recreated = created.find((row) => row.document_id !== originalId);
  assert.ok(recreated, 'the recreated path is a new document');
  assert.notEqual(recreated.document_id, originalId);
});

test('Scenario B: authored prepared opening publishes ordinal 1 at sequence 1, then a continuation sits at base 1', async () => {
  const pin = await profileWithSkills(fx.runtime, alice.userId, [], key());
  const launched = await seedStory(fx, { pin, purpose: 'prepared-opening' });
  assert.equal(launched.attemptId, null);
  const release = preparedRelease();
  const collectionId = await storyCollectionId(fx, launched.storyId);
  await fx.runtime.transaction((tx) =>
    commitPreparedOpening(tx, {
      storyId: launched.storyId,
      userId: alice.userId,
      admissionId: launched.admissionId,
      collectionId,
      release,
    }),
  );
  const p = pubAt(await pubs(launched.storyId), 0);
  assert.deepEqual(
    [p.sequence, p.kind, p.provenance, p.passage_ordinal, p.attempt_id],
    [1, 'passage', 'authored', 1, null],
  );
  assert.ok(Array.isArray(p.offered_intentions));
  assert.equal(p.offered_intentions.length, 3);
  assert.equal(
    (
      await queryOne<CountRow>(
        admin,
        'select count(*)::int as n from story_play_attempt a join story_play_admission ad on ad.id = a.admission_id where ad.story_id = $1',
        [launched.storyId],
      )
    ).n,
    0,
  );
  const rel = await queryOne<PreparedReleaseRelRow>(
    admin,
    'select prepared_release_key, prepared_release_version, prepared_release_digest from story_publication where id = $1',
    [p.id],
  );
  assert.deepEqual(
    [
      rel.prepared_release_key,
      rel.prepared_release_version,
      rel.prepared_release_digest,
    ],
    [release.key, release.version, release.digest],
  );

  const next = await seedNextAdmission(fx, launched.storyId, 1);
  const adm = await queryOne<AdmissionContinuationRow>(
    admin,
    'select purpose, base_sequence, base_kind, chosen_option_ordinal from story_play_admission where id = $1',
    [next.admissionId],
  );
  assert.deepEqual(
    [adm.purpose, adm.base_sequence, adm.base_kind, adm.chosen_option_ordinal],
    ['continuation', 1, 'passage', 1],
  );
});

test('Lifecycle refusals: shapes, intentions, composite FKs', async () => {
  // an initialization admission with a non-NULL base_kind is refused by the schema
  const pin = await profileWithSkills(fx.runtime, alice.userId, [], key());
  const l = await seedStory(fx, { pin, openingPolicy: 'hold' });
  await assert.rejects(
    withMigrator(fx, (c) =>
      insertAdmission(c, l.admissionId, {
        purpose: 'initialization',
        baseSequence: 0,
        baseKind: 'foundation',
      }),
    ),
  );
  // a foundation proposal containing a passage, and an opening without intentions, are recoverable refusals
  const started = await startAttempt(fx, l);
  const init = await composeFor(fx.runtime, started);
  const withPassage = await init.bindings.invoke(
    'submit_proposal',
    {
      passage: { kind: 'direct', text: 'x' },
      changes: [],
      privateRetain: [],
      releaseDrafts: [],
    },
    { effectKey: 'bad-1', signal: new AbortController().signal },
  );
  assert.equal(withPassage.outcome.kind, 'recoverable');
  assert.equal(await statusOf(started.attemptId), 'running');
  // an authored release without intentions is refused before anything is written
  const pre = await seedStory(fx, { pin, purpose: 'prepared-opening' });
  const preCollectionId = await storyCollectionId(fx, pre.storyId);
  await assert.rejects(
    fx.runtime.transaction((tx) =>
      commitPreparedOpening(tx, {
        storyId: pre.storyId,
        userId: alice.userId,
        admissionId: pre.admissionId,
        collectionId: preCollectionId,
        release: preparedRelease({ offeredIntentions: [] }),
      }),
    ),
  );
  assert.equal((await pubs(pre.storyId)).length, 0);
  // composite FKs hold on every publication row
  const bad = await q<IdRow>(
    `select p.id from story_publication p
      left join story_play_admission a on a.id = p.admission_id and a.story_id = p.story_id
        and a.publication_sequence = p.sequence and a.publication_kind = p.kind and a.publication_provenance = p.provenance
      where a.id is null`,
  );
  assert.equal(bad.length, 0);
  const invalid = await q<ConstraintNameRow>(
    `select conname from pg_constraint where not convalidated`,
  );
  assert.deepEqual(invalid, []);
});

test('CAM-Q4 / AUTHZ-Q3: archive reads exact versions; can_read without can_play reads; non-member and removed member are refused', async () => {
  await addMember(fx, A.storyId, bob.userId, [false, true, false]);
  await addMember(fx, A.storyId, 'dave', [false, true, true]);
  await withMigrator(fx, (c) =>
    c.query(
      `delete from story_member where story_id = $1 and user_id = 'dave'`,
      [A.storyId],
    ),
  );
  const archive = await listPublications(fx.runtime, bob, {
    storyId: A.storyId,
  });
  assert.equal(
    archive.kind,
    'ok',
    'a reader without can_play is allowed (R1-5)',
  );
  const all = await pubs(A.storyId);
  assert.deepEqual(
    [pubAt(all, 0).kind, pubAt(all, 0).provenance],
    ['foundation', 'generated'],
  );
  const foundation = await readArchiveDocuments(fx.runtime, bob, {
    storyId: A.storyId,
    publicationId: pubAt(all, 0).id,
  });
  assert.ok(foundation.kind === 'ok');
  assert.equal(foundation.edition, pubAt(all, 0).collection_edition);
  // history keeps each version of the edited document
  const docA = await queryOne<DocVersionRow>(
    admin,
    `select d.document_id, d.version_id from story_publication_document pd join collection_document_version d on d.version_id = pd.version_id where pd.publication_id = $1 and d.path like '%characters/a.md'`,
    [pubAt(all, 2).id],
  );
  const exact = await readArchiveDocument(fx.runtime, bob, {
    storyId: A.storyId,
    publicationId: pubAt(all, 2).id,
    documentId: docA.document_id,
    versionId: docA.version_id,
  });
  assert.match(JSON.stringify(exact), /ferry-keeper/);
  const history = await readDocumentHistory(fx.runtime, bob, {
    storyId: A.storyId,
    publicationId: pubAt(all, 2).id,
    documentId: docA.document_id,
  });
  assert.ok(JSON.stringify(history).length > 0);
  const expectDenied = (error: unknown) => {
    assert.ok(error instanceof AuthorityDenied);
    return true;
  };
  for (const actor of [carol, { userId: 'dave' }]) {
    await assert.rejects(
      listPublications(fx.runtime, actor, { storyId: A.storyId }),
      expectDenied,
    );
    await assert.rejects(
      readArchiveDocuments(fx.runtime, actor, {
        storyId: A.storyId,
        publicationId: pubAt(all, 0).id,
      }),
      expectDenied,
    );
  }
  // no working, scratch, draft, receipt or adopted-source content is reachable: not in the player's
  // passages, and not as a document of any publication
  assert.doesNotMatch(
    JSON.stringify(archive),
    /Maybe the flood comes early|late/,
  );
  for (const publication of all) {
    const listed = requireArchiveOk(
      await readArchiveDocuments(fx.runtime, bob, {
        storyId: A.storyId,
        publicationId: publication.id,
      }),
    );
    assert.doesNotMatch(
      JSON.stringify(listed.items),
      /scratch|idea|never|late|extra/,
    );
  }
});

test('CAM-Q5: at-hand rows per publication drop scratch and unselected files and keep the adoption scope', async () => {
  const rows = await q<AtHandRow>(
    `select p.sequence, h.ordinal, h.scope, h.document_id from story_publication_at_hand h
       join story_publication p on p.id = h.publication_id where p.story_id = $1 order by p.sequence, h.ordinal`,
    [A.storyId],
  );
  assert.ok(rows.length > 0);
  for (const r of rows) {
    assert.ok(!r.scope.includes('scratch'), 'scratch never appears');
  }
  assert.ok(rows.every((r) => r.ordinal < 20));
  // The adopted body read in the initialization is at hand; the body only grep matched is not.
  const adopted = rows.filter((r) => r.scope.startsWith('adoption:'));
  assert.deepEqual(
    adopted.map((r) => [r.sequence, r.scope, r.document_id]),
    [
      [
        1,
        `adoption:${loreOf().collectionId}@${String(loreOf().edition)}`,
        (() => {
          const doc = loreOf().documents.get('lore/rivers.md');
          assert.ok(doc);
          return doc.documentId;
        })(),
      ],
    ],
  );
});

test('Concurrency: two concurrent publications of one admission return one publication; a revocation racing a read is ordered', async () => {
  const pin = await profileWithSkills(fx.runtime, alice.userId, [], key());
  const l = await seedStory(fx, { pin, openingPolicy: 'hold' });
  const started = await startAttempt(fx, l);
  const mission = await composeFor(fx.runtime, started);
  const run = await runScripted(mission, [
    () =>
      proposals(
        call('x1', 'write_file', {
          path: '/story/characters/z.md',
          content: 'Zed.\n',
        }),
      ),
    () =>
      proposals(
        submit('x2', {
          changes: [{ path: '/story/characters/z.md' }],
          privateRetain: [],
          releaseDrafts: [],
        }),
      ),
  ]);
  assert.equal(run.outcome.code, 'ok', sealedSummary(run));
  const prepared = await preparePublication(fx.runtime, {
    attemptId: started.attemptId,
    userId: started.userId,
  });
  const [one, two] = await Promise.all([
    publishSealed(fx.runtime, started, prepared),
    publishSealed(fx.runtime, started, prepared),
  ]);
  assert.equal(one.publicationId, two.publicationId);
  assert.equal(one.sequence, two.sequence);
  assert.equal((await pubs(l.storyId)).length, 1);
  assert.ok(one.replayed !== two.replayed);
  assert.ok(one.replayed || two.replayed);

  // a revocation racing a read: each read either completes before the revocation commits or is refused after it
  const reader = 'racer';
  await addMember(fx, l.storyId, reader, [false, true, false]);
  const reads = Array.from({ length: 8 }, () =>
    readArchiveDocuments(
      fx.runtime,
      { userId: reader },
      { storyId: l.storyId },
    ).then(
      () => 'ok' as const,
      (e: unknown) =>
        e instanceof AuthorityDenied
          ? ('denied' as const)
          : Promise.reject(e instanceof Error ? e : new Error(String(e))),
    ),
  );
  await withMigrator(fx, (c) =>
    c.query(`delete from story_member where story_id = $1 and user_id = $2`, [
      l.storyId,
      reader,
    ]),
  );
  const outcomes = await Promise.all(reads);
  const allowed: readonly ('ok' | 'denied')[] = ['ok', 'denied'];
  assert.ok(outcomes.every((o) => allowed.includes(o)));
  await assert.rejects(
    readArchiveDocuments(
      fx.runtime,
      { userId: reader },
      { storyId: l.storyId },
    ),
    (error: unknown) => {
      assert.ok(error instanceof AuthorityDenied);
      return true;
    },
  );
});

test('Evidence and erasure: every mutation has a revision and an effect row; erasing a sealed body before publication refuses it; eraseContent on a draft reads as erased', async () => {
  // contiguous revision ordinals and an effect row per tool invocation for every set of Scenario A
  for (const a of A.attempts) {
    const revs = await q<RevisionSeqRow>(
      'select revision_seq::int as s from story_play_working_revision where working_set_id = $1 order by 1',
      [a.setId],
    );
    revs.forEach((r, i) => {
      assert.equal(r.s, i + 1, 'contiguous revisions survive settlement');
    });
    assert.ok(
      (
        await queryOne<CountRow>(
          admin,
          'select count(*)::int as n from working_receipt where working_set_id = $1',
          [a.setId],
        )
      ).n > 0,
    );
  }
  // erase a sealed body before publication: publication refuses with nothing written
  const pin = await profileWithSkills(fx.runtime, alice.userId, [], key());
  const l = await seedStory(fx, { pin, openingPolicy: 'hold' });
  const started = await startAttempt(fx, l);
  const mission = await composeFor(fx.runtime, started);
  const run = await runScripted(mission, [
    () =>
      proposals(
        call('e1', 'write_file', {
          path: '/story/characters/e.md',
          content: 'Erase me.\n',
        }),
      ),
    () =>
      proposals(
        submit('e2', {
          changes: [{ path: '/story/characters/e.md' }],
          privateRetain: [],
          releaseDrafts: [],
        }),
      ),
  ]);
  assert.equal(run.outcome.code, 'ok', sealedSummary(run));
  const digest = (
    await queryOne<ContentDigestRow>(
      admin,
      `select content_digest from story_play_working_revision where working_set_id = $1 order by revision_seq desc limit 1`,
      [started.setId],
    )
  ).content_digest;
  const erased = await eraseContent(fx.runtime, l.storyId, digest);
  assert.equal(erased.kind, 'erased');
  await assert.rejects(publishSealed(fx.runtime, started), /content-erased/);
  assert.equal((await pubs(l.storyId)).length, 0);
  assert.equal(await statusOf(started.attemptId), 'sealed');
  // a retained draft erased: draft, revision and effect read as erased with no substitution
  const draftDigest = (
    await queryOne<ContentDigestRow>(
      admin,
      'select content_digest from story_retained_draft where id = $1',
      [A.draftId],
    )
  ).content_digest;
  assert.equal(
    (await eraseContent(fx.runtime, A.storyId, draftDigest)).kind,
    'erased',
  );
  const erasedRows = await q<ErasedAtRow>(
    'select erased_at from story_play_content where story_id = $1 and digest = $2',
    [A.storyId, draftDigest],
  );
  const erased0 = erasedRows[0];
  assert.ok(erased0);
  assert.ok(erased0.erased_at);
  assert.equal(
    (
      await queryOne<CountRow>(
        admin,
        'select count(*)::int as n from story_play_content c where c.story_id = $1 and c.erased_at is null and c.base_digest = $2',
        [A.storyId, draftDigest],
      )
    ).n,
    0,
    'I-1: no live row keeps an erased base',
  );
});

test('Grep safety: a polynomial pattern over /story returns incomplete deadline within the deadline plus slack, and the event loop stays responsive', async () => {
  const pin = await profileWithSkills(fx.runtime, alice.userId, [], key());
  const l = await seedStory(fx, { pin, openingPolicy: 'hold' });
  const started = await startAttempt(fx, l);
  const mission = await composeFor(fx.runtime, started);
  const sig = new AbortController().signal;
  await mission.bindings.invoke(
    'write_file',
    { path: '/story/characters/long.md', content: `${'a'.repeat(300)}c\n` },
    { effectKey: 'g-w', signal: sig },
  );
  let ticks = 0;
  const timer = setInterval(() => (ticks += 1), 20);
  const t0 = performance.now();
  const r = await mission.bindings.invoke(
    'grep',
    { pattern: 'a*a*a*a*a*b', path: '/story' },
    { effectKey: 'g-1', signal: sig },
  );
  const elapsed = performance.now() - t0;
  clearInterval(timer);
  assert.equal(r.outcome.kind, 'ok');
  const out = r.outcome.output;
  assert.ok(typeof out === 'object' && out !== null && !Array.isArray(out));
  assert.equal(Reflect.get(out, 'incomplete'), 'deadline');
  assert.ok(elapsed < 5000 + 2500, `grep took ${String(elapsed)}ms`);
  if (elapsed > 500) {
    assert.ok(ticks > 0, 'the event loop stayed responsive');
  }
});

test('Export safety: exports cannot reach the publication or admission bodies; no non-test importer; commitManagedEdition stays in publication/', async () => {
  const pkg = z
    .object({ exports: z.record(z.string(), z.unknown()) })
    .parse(
      JSON.parse(
        readFileSync(resolve(__dirname, '../../../../package.json'), 'utf8'),
      ),
    );
  assert.deepEqual(Object.keys(pkg.exports).sort(), [
    '.',
    './activities',
    './commands',
    './db',
    './execution',
    './inspection',
    './progress',
    './reads',
    './schemas',
    './workflows',
  ]);
  // `./commands` publishes composers and status reads, never the admission or publication bodies.
  const commands = Object.keys(
    await import('../../../src/legacy/commands/index.js'),
  );
  for (const name of [
    'commitPublication',
    'publishGenerated',
    'persistAdmission',
    'insertFundedAttempt',
  ]) {
    assert.ok(!commands.includes(name), `${name} exported by ./commands`);
  }
  const root = resolve(__dirname, '../../../../../../..');
  const indexText = readFileSync(
    resolve(root, 'packages/domain/story-play/src/legacy/index.ts'),
    'utf8',
  );
  for (const name of [
    'commitPublication',
    'publishGenerated',
    'commitPreparedOpening',
    'prepareAuthored',
  ]) {
    assert.ok(
      !new RegExp(`\\b${name}\\b`).test(indexText.replace(/\/\/.*$/gm, '')),
      `${name} exported`,
    );
  }
  // The public values are the archive reads, the two verified prepared-release entries and the deployment schema.
  assert.deepEqual(
    Object.keys(await import('../../../src/legacy/index.js'))
      .filter(
        (name) =>
          name !== '__esModule' &&
          name !== 'default' &&
          name !== 'module.exports',
      )
      .sort(),
    [
      'offscreenDeploymentSchema',
      'publishPreparedOpening',
      'readArchiveDocument',
      'readArchiveDocuments',
      'readDocumentHistory',
      'verifyPreparedRelease',
    ],
  );
  const sources: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir)) {
      if (
        [
          'node_modules',
          'dist',
          'build',
          '.next',
          '.git',
          'test',
          'tests',
        ].includes(e)
      ) {
        continue;
      }
      const p = join(dir, e);
      const s = statSync(p);
      if (s.isDirectory()) {
        walk(p);
      } else if (
        /\.(ts|tsx|mts|mjs|js)$/.test(e) &&
        !/\.(test|integration)\./.test(e)
      ) {
        sources.push(p);
      }
    }
  };
  walk(resolve(root, 'packages'));
  walk(resolve(root, 'apps'));
  const own = resolve(root, 'packages/domain/story-play/src/legacy');
  const importers = sources.filter((f) => {
    const text = readFileSync(f, 'utf8');
    // Only the HTTP host and the Worker may compose admissions.
    const hosts = [
      resolve(root, 'apps/api/src'),
      resolve(root, 'apps/worker/src'),
    ];
    return (
      /story-play\/(src|dist)\/(publication|commands)\//.test(text) ||
      (!f.startsWith(own) &&
        text.includes('@offscreen/story-play/publication')) ||
      (!f.startsWith(own) &&
        !hosts.some((host) => f.startsWith(host)) &&
        /@offscreen\/story-play\/(commands|execution|activities)/.test(text))
    );
  });
  assert.deepEqual(importers, []);
  const callers = sources.filter(
    (f) =>
      !f.startsWith(
        resolve(root, 'packages/platform/document-collections/src'),
      ) &&
      !f.startsWith(resolve(own, 'publication')) &&
      /\bcommitManagedEdition\s*\(/.test(readFileSync(f, 'utf8')),
  );
  assert.deepEqual(callers, [], 'R1-13');
});
