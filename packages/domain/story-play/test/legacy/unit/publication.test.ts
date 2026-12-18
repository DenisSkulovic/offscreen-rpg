import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  convertAtHand,
  finalizeAtHand,
  parseAdoptionScope,
} from '../../../src/legacy/publication/writer-references.js';
import { MAX_AT_HAND } from '../../../src/legacy/db/tables/index.js';
import {
  ascendingDigests,
  draftBelongsTo,
} from '../../../src/legacy/workspace/drafts/settle.js';
import {
  editionChanges,
  nextPassageOrdinal,
  passagePathFor,
  prepareAuthored,
  PublicationRefusal,
  titleOf,
  type PreparedRelease,
} from '../../../src/legacy/publication/prepare.js';
import { publishGenerated } from '../../../src/legacy/publication/publish-attempt.js';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const none = {
  changedSupporting: [] as string[],
  removed: new Set<string>(),
  adoptionScopes: new Set<string>(),
};
const code = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return error instanceof Error && 'code' in error ? error.code : undefined;
  }
  return undefined;
};

test('at-hand: scratch dropped, candidate kept only in the new edition, removals dropped', () => {
  const rows = convertAtHand({
    ...none,
    removed: new Set([id(3)]),
    editionMembers: new Set([id(1), id(3)]),
    observations: [
      { scope: 'working:scratch', documentId: id(1), ordinal: 1 },
      { scope: 'working:candidate', documentId: id(1), ordinal: 2 },
      { scope: 'working:candidate', documentId: id(2), ordinal: 3 }, // unselected new document
      { scope: 'working:candidate', documentId: id(3), ordinal: 4 }, // removed
    ],
  });
  assert.deepEqual(rows, [{ scope: 'managed', documentId: id(1), recency: 2 }]);
});

test('at-hand: adoption kept only when captured; recency then document id; changed ranks last', () => {
  const adopted = `adoption:${id(9)}@4`;
  const rows = convertAtHand({
    ...none,
    changedSupporting: [id(5)],
    adoptionScopes: new Set([adopted]),
    editionMembers: new Set([id(1), id(2), id(5)]),
    observations: [
      { scope: adopted, documentId: id(7), ordinal: 5 },
      { scope: `adoption:${id(8)}@1`, documentId: id(7), ordinal: 9 }, // not captured
      { scope: 'working:candidate', documentId: id(2), ordinal: 3 },
      { scope: 'working:candidate', documentId: id(1), ordinal: 3 },
      { scope: 'working:candidate', documentId: id(1), ordinal: 1 }, // older duplicate
    ],
  });
  assert.deepEqual(
    rows.map((r) => [r.scope, r.documentId]),
    [
      [adopted, id(7)],
      ['managed', id(1)],
      ['managed', id(2)],
      ['managed', id(5)],
    ],
  );
  assert.deepEqual(parseAdoptionScope(adopted), {
    collectionId: id(9),
    edition: 4,
  });
  assert.equal(parseAdoptionScope('adoption:x'), undefined);
});

test('at-hand: unresolvable entries are dropped before the cap of 20', () => {
  const ordered = Array.from({ length: 30 }, (_, i) => ({
    scope: 'managed',
    documentId: id(i),
    recency: 100 - i,
  }));
  const rows = finalizeAtHand(ordered, (_s, d) =>
    d === id(0) ? undefined : `v-${d}`,
  );
  assert.equal(rows.length, MAX_AT_HAND);
  const first = rows[0];
  const last = rows.at(-1);
  assert.ok(first);
  assert.ok(last);
  assert.equal(first.documentId, id(1));
  assert.equal(last.documentId, id(20));
});

test('drafts: a draft belongs to publication p when created <= p < released', () => {
  const d = { createdAtSequence: 2, releasedAtSequence: 4 as number | null };
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((s) => draftBelongsTo(d, s)),
    [false, true, true, false, false],
  );
  assert.equal(
    draftBelongsTo({ createdAtSequence: 2, releasedAtSequence: null }, 99),
    true,
  );
  assert.deepEqual(ascendingDigests(['b', 'a', 'b', 'C']), ['C', 'a', 'b']);
});

test('ordinal allocation: previous maximum plus one, first passage is 1', () => {
  assert.equal(nextPassageOrdinal(null), 1);
  assert.equal(nextPassageOrdinal(7), 8);
  assert.equal(passagePathFor(12), 'passages/0012.md');
  assert.equal(titleOf('notes/the-harbor.md'), 'the-harbor');
});

test('edition changes: add, modify, move, remove and a direct passage, keeping working ids', () => {
  const texts = new Map([
    ['a'.repeat(64), 'A'],
    ['b'.repeat(64), 'B'],
    ['c'.repeat(64), 'C'],
  ]);
  const cap = (over: object) => ({
    documentId: id(1),
    kind: 'added' as const,
    baseVersionId: null as string | null,
    path: 'x.md' as string | null,
    bodySha256: 'a'.repeat(64) as string | null,
    revision: 1,
    ...over,
  });
  const built = editionChanges({
    texts,
    passagePath: 'passages/0002.md',
    passage: {
      kind: 'direct',
      digest: 'c'.repeat(64),
      documentId: null,
      baseVersionId: null,
      path: null,
      revision: null,
    },
    changes: [
      cap({}),
      cap({
        documentId: id(2),
        kind: 'modified',
        baseVersionId: id(20),
        bodySha256: 'b'.repeat(64),
      }),
      cap({
        documentId: id(3),
        kind: 'removed',
        baseVersionId: id(30),
        path: null,
        bodySha256: null,
      }),
    ],
  });
  assert.deepEqual(
    built.changes.map((c) => c.kind),
    ['create', 'update', 'remove', 'create'],
  );
  assert.deepEqual(built.ids, [id(1), id(2), id(3), null]);
});

const release = (n: number): PreparedRelease => ({
  key: 'k',
  version: '1',
  digest: 'f'.repeat(64),
  passage: { path: 'passages/0001.md', text: 'Once.' },
  documents: [],
  offeredIntentions: Array.from({ length: n }, (_, i) => ({
    label: `L${String(i)}`,
    intent: `I${String(i)}`,
  })),
});
const target = {
  storyId: id(1),
  userId: 'u',
  admissionId: id(2),
  collectionId: id(3),
};

test('authored release: 1..4 intentions, otherwise refused before anything is written', () => {
  assert.equal(
    prepareAuthored({ ...target, release: release(4) }).offeredIntentions
      ?.length,
    4,
  );
  for (const n of [0, 5]) {
    assert.equal(
      code(() => prepareAuthored({ ...target, release: release(n) })),
      'invalid-release',
    );
  }
  assert.throws(
    () =>
      prepareAuthored({ ...target, release: { ...release(1), digest: 'x' } }),
    PublicationRefusal,
  );
});

test('no export path and no clearance input', () => {
  const pkg = z
    .object({ exports: z.record(z.string(), z.unknown()) })
    .parse(JSON.parse(readFileSync('package.json', 'utf8')));
  assert.deepEqual(Object.keys(pkg.exports), [
    '.',
    './commands',
    './execution',
    './activities',
    './workflows',
    './db',
    './reads',
    './schemas',
    './progress',
    './inspection',
  ]);
  // The one authorized publication export is the verified prepared opening.
  const index = readFileSync('src/legacy/index.ts', 'utf8').replace(
    /\/\/.*/g,
    '',
  );
  const authorized =
    "export { publishPreparedOpening } from './publication/prepared-opening.js';";
  assert.ok(index.includes(authorized));
  // Only exported names are judged: a module path may say `publication`. `export *` would hide names.
  const others = index.replace(authorized, '');
  assert.doesNotMatch(others, /export \*/);
  assert.doesNotMatch(
    others.replace(/from '[^']+'/g, ''),
    /publication|publish/i,
  );
  const code = (path: string) =>
    readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  for (const f of [
    'commit',
    'prepared-opening',
    'prepare',
    'submit-preflight',
  ]) {
    assert.doesNotMatch(code(`src/legacy/publication/${f}.ts`), /clearance/i);
  }
  // `publishGenerated` shares a file with its financial caller but takes no clearance.
  const generated = /export async function publishGenerated\([\s\S]*?\n}/.exec(
    code('src/legacy/publication/publish-attempt.ts'),
  );
  assert.ok(generated);
  assert.doesNotMatch(generated[0], /clearance/i);
});

test('a prepared publication of another attempt is refused before any statement', async () => {
  // Any statement sent would fail with its own error instead of the refusal.
  const { db } = scriptedDatabase(({ text }) =>
    /^(begin|commit|rollback)/.test(text)
      ? []
      : new Error('a statement was sent'),
  );
  await assert.rejects(
    db.transaction(async (tx) => {
      // Contract: a prepared publication of another attempt is refused. The bare
      // `{ attemptId }` is deliberately incomplete, so the call goes around the typed signature.
      const args: unknown[] = [
        tx,
        { attemptId: id(1), executorRef: 'e', prepared: { attemptId: id(2) } },
      ];
      await Reflect.apply(publishGenerated, undefined, args);
    }),
    (error) =>
      error instanceof PublicationRefusal && error.code === 'foreign-admission',
  );
});

test('./commands exposes composers; no host entry exposes a publication body', async () => {
  const commands = Object.keys(await import('@offscreen/story-play/commands'));
  for (const name of ['launchStory', 'admitRetry', 'readLaunchStatus']) {
    assert.ok(commands.includes(name), name);
  }
  const execution = Object.keys(
    await import('@offscreen/story-play/execution'),
  );
  for (const name of [...commands, ...execution]) {
    assert.doesNotMatch(name, /publish|commitPublication|InTransaction/i);
  }
});
