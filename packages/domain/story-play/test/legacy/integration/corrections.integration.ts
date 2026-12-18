// WVW-07 review-correction native suite: content failure mapping, effect rows for every
// operation, the revision story guard (L7) and erasure with a live dependent (L2).
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import { AuthorityDenied } from '@offscreen/stories';
import { createFence } from '../../../src/legacy/writing/attempts/fence.js';
import { eraseContent } from '../../../src/legacy/content/erase.js';
import { ContentErasedRefusal } from '../../../src/legacy/workspace/file-errors.js';
import {
  GrepRefusal,
  grepSnapshot,
  workingGrepMount,
} from '../../../src/legacy/writing/retrieval/grep.js';
import { allocateRevision } from '../../../src/legacy/workspace/revisions.js';
import { refusalOf } from '../../../src/legacy/writing/tools/workspace.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import {
  clearErasureMarker,
  headRow,
  openWorking,
  queryRows,
  seedStory,
  sha256,
} from '../../fixtures/rows.js';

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

interface EffectRow extends Record<string, unknown> {
  effect_key: string;
  status: string;
  tool_name: string;
  served_observations: unknown;
  result_digest: string | null;
}

interface BaseDigestRow extends Record<string, unknown> {
  base_digest: string | null;
}

const rows = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => queryRows<T>(admin, text, params);
const effectsOf = (attemptId: string) =>
  rows<EffectRow>(
    `select effect_key, status, tool_name, served_observations, result_digest
     from story_play_tool_effect where attempt_id = $1 order by ordinal`,
    [attemptId],
  );

const prose = (lines: number) =>
  Array.from(
    { length: lines },
    (_, i) =>
      `Line ${String(i)}: the quick brown fox ${String((i * 7919) % 1000)} jumps.`,
  ).join('\n');

test('readFile of an erased working document is the mapped recoverable class and records the refusal', async () => {
  const h = await openWorking(fx);
  await h.mount().fs.writeFile('gone.md', 'text to be erased');
  await eraseContent(fx.runtime, h.storyId, sha256('text to be erased'));
  await assert.rejects(h.mount().fs.readFile('gone.md'), AuthorityDenied);
  await clearErasureMarker(fx, h.attemptId);
  const before = (await effectsOf(h.attemptId)).length;
  const read = h.mount();
  await assert.rejects(read.fs.readFile('gone.md'), (e: unknown) => {
    assert.ok(e instanceof ContentErasedRefusal);
    const refusal = refusalOf(e);
    assert.ok(refusal);
    assert.equal(refusal.refusal, 'recoverable');
    assert.equal(refusal.code, 'content-erased');
    return true;
  });
  assert.deepEqual(read.observed, [
    { kind: 'known-no-effect', reason: 'FilesystemError' },
  ]);
  const after = await effectsOf(h.attemptId);
  assert.equal(after.length, before + 1);
  assert.equal(after.at(-1)?.status, 'recoverable');
  assert.equal(after.at(-1)?.served_observations, null);
});

test('writeFile over a document whose current body was erased succeeds as a full frame', async () => {
  const h = await openWorking(fx);
  const body = prose(120);
  await h.mount().fs.writeFile('doc.md', body);
  await eraseContent(fx.runtime, h.storyId, sha256(body));
  const next = `${body}\nand one more line`;
  await assert.rejects(h.mount().fs.writeFile('doc.md', next), AuthorityDenied);
  await clearErasureMarker(fx, h.attemptId);
  await h.mount().fs.writeFile('doc.md', next);
  assert.equal(await h.mount().fs.readFile('doc.md'), next);
  const content = headRow(
    await rows<BaseDigestRow>(
      'select base_digest from story_play_content where story_id = $1 and digest = $2',
      [h.storyId, sha256(next)],
    ),
    'written content row',
  );
  assert.equal(content.base_digest, null, 'an erased base is no base');
});

test('every invoked operation records exactly one effect row', async () => {
  const h = await openWorking(fx, { base: { 'base.md': 'base body' } });
  await h.mount().fs.writeFile('a/one.md', 'one');
  const fence = createFence({
    storyId: h.storyId,
    userId: h.owner.userId,
    attemptId: h.attemptId,
    executorRef: h.executorRef,
  });
  const counted = async (
    run: (m: ReturnType<typeof h.mount>) => Promise<unknown>,
  ) => {
    const m = h.mount();
    const before = (await effectsOf(h.attemptId)).length;
    await run(m).catch(() => undefined);
    const rowsAfter = await effectsOf(h.attemptId);
    const mine = rowsAfter.filter(
      (r) => r.effect_key === m.invocation.effectKey,
    );
    assert.equal(mine.length, 1, 'one row for this invocation');
    assert.equal(rowsAfter.length, before + 1);
    return headRow(mine, 'effect row for invocation');
  };

  const read = await counted((m) => m.fs.readFile('a/one.md'));
  assert.equal(read.status, 'ok');
  assert.ok(Array.isArray(read.served_observations));
  assert.equal(read.served_observations.length, 1);
  for (const op of [
    (m: ReturnType<typeof h.mount>) => m.fs.stat('a/one.md'),
    (m: ReturnType<typeof h.mount>) => m.fs.exists('a'),
    (m: ReturnType<typeof h.mount>) => m.fs.exists('missing'),
    (m: ReturnType<typeof h.mount>) => m.fs.readdir('/'),
  ]) {
    const row = await counted(op);
    assert.equal(row.status, 'ok');
    assert.equal(row.served_observations, null);
  }
  const refused = await counted((m) => m.fs.readFile('missing.md'));
  assert.equal(refused.status, 'recoverable');

  const grepOnce = async (
    pattern: string,
    deadlineMs: number,
  ): Promise<{ incomplete: unknown; status: string }> => {
    const m = h.mount();
    const before = (await effectsOf(h.attemptId)).length;
    const outcome = await grepSnapshot(
      {
        db: fx.runtime,
        storyId: h.storyId,
        userId: h.owner.userId,
        attemptId: h.attemptId,
        executorRef: h.executorRef,
        fence,
        invocation: m.invocation,
        signal: new AbortController().signal,
        deadlineMs,
      },
      [
        workingGrepMount({
          prefix: '',
          storyId: h.storyId,
          attemptId: h.attemptId,
          setId: h.setId,
          area: 'candidate',
        }),
      ],
      {
        path: '',
        pattern,
        caseSensitive: true,
        contextLines: 0,
        maxResults: 10,
      },
    ).catch((error: unknown) => {
      if (error instanceof Error) {
        return error;
      }
      throw error;
    });
    const rowsAfter = await effectsOf(h.attemptId);
    assert.equal(rowsAfter.length, before + 1, 'one grep effect row');
    const row = rowsAfter.at(-1);
    assert.ok(row);
    assert.equal(row.effect_key, m.invocation.effectKey);
    return {
      incomplete:
        outcome instanceof Error
          ? outcome.constructor.name
          : outcome.incomplete,
      status: row.status,
    };
  };
  const stopped = await grepOnce('one', 0);
  assert.equal(stopped.status, 'ok');
  assert.equal(stopped.incomplete, 'deadline');
  const refusedGrep = await grepOnce('(', 5000);
  assert.equal(refusedGrep.status, 'recoverable');
  assert.equal(refusedGrep.incomplete, GrepRefusal.name);
  const normal = await grepOnce('one', 5000);
  assert.equal(normal.status, 'ok');
  assert.equal(normal.incomplete, null);
});

test('a revision write with a mismatched story id is refused AuthorityDenied (L7)', async () => {
  const h = await openWorking(fx);
  const other = await seedStory(fx);
  assert.notEqual(other.storyId, h.storyId);
  await assert.rejects(
    fx.runtime.transaction((tx) =>
      allocateRevision(tx, h.setId, h.attemptId, other.storyId),
    ),
    AuthorityDenied,
  );
  const ok = await fx.runtime.transaction((tx) =>
    allocateRevision(tx, h.setId, h.attemptId, h.storyId),
  );
  assert.equal(ok.revisionSeq, 1);
});

test('an erasure with a live dependent still succeeds after the lock-order change (L2)', async () => {
  const h = await openWorking(fx);
  const body = prose(200);
  await h.mount().fs.writeFile('chain.md', body);
  const edited = `${body}\nan appended line`;
  await h.mount().fs.writeFile('chain.md', edited);
  const dependent = headRow(
    await rows<BaseDigestRow>(
      'select base_digest from story_play_content where story_id = $1 and digest = $2',
      [h.storyId, sha256(edited)],
    ),
    'dependent content row',
  );
  assert.equal(
    dependent.base_digest,
    sha256(body),
    'the edit is a live dependent',
  );
  const result = await eraseContent(fx.runtime, h.storyId, sha256(body));
  assert.equal(result.kind, 'erased');
  await assert.rejects(h.mount().fs.readFile('chain.md'), AuthorityDenied);
  await clearErasureMarker(fx, h.attemptId);
  assert.equal(await h.mount().fs.readFile('chain.md'), edited);
});
