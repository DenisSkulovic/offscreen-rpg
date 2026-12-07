import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { Db, Tx } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import { CorruptContentError, digestOf } from '@offscreen/text-versioning';
import { prepareContent } from '../../src/content/content.js';
import { captureBodies, inputsLive } from '../../src/steps/capture.js';
import { recoverStep } from '../../src/steps/recover.js';
import { recordUnreservedStep } from '../../src/steps/reserve.js';
import { storeResult } from '../../src/steps/settle.js';

type Rows = Record<string, unknown>[];

/** Records every statement and insert; `answer` supplies the rows of each statement. */
function fakeDb(answer: (text: string, params: unknown[]) => Rows) {
  const statements: string[] = [];
  const inserted: { digest: string; class: string }[] = [];
  const tx = {
    execute: async (query: SQL) => {
      const built = new PgDialect().sqlToQuery(query);
      statements.push(built.sql);
      return { rows: answer(built.sql, built.params) };
    },
    insert: () => ({
      values: (row: { digest: string; class: string }) => ({
        onConflictDoUpdate: async () => {
          inserted.push(row);
        },
      }),
    }),
  } as unknown as Tx;
  const db = {
    transaction: <T>(run: (t: Tx) => Promise<T>) => run(tx),
  } as unknown as Db;
  return { db, tx, statements, inserted };
}

const tombstone = (digest: string) => ({
  digest,
  encoding: 'raw',
  base_digest: null,
  depth: 0,
  chain_bytes: 0,
  class: 'optional',
  erased_at: '2026-01-01',
});
const body = (text: string) => ({ text, mediaType: 'text/plain' });
const writes = (statements: string[]) =>
  statements.filter((s) =>
    /\b(insert|update|delete)\b/.test(s.replace(/for (no key )?update/g, '')),
  );

test('captureBodies locks the scope first and inserts optional rows once, in digest order', async () => {
  const fake = fakeDb(() => []);
  const captured = await captureBodies(fake.db, 's', [
    body('b'),
    body('a'),
    body('b'),
  ]);
  assert.match(fake.statements[0]!, /pg_advisory_xact_lock_shared/);
  assert.deepEqual(
    captured.map((c) => c.digest),
    [digestOf('b'), digestOf('a'), digestOf('b')],
  );
  assert.deepEqual(
    fake.inserted.map((r) => r.digest),
    [digestOf('a'), digestOf('b')].sort(),
  );
  assert.ok(fake.inserted.every((r) => r.class === 'optional'));
});

test('an erased tombstone writes nothing for that digest and does not abort the rest', async () => {
  const erased = digestOf('gone');
  const fake = fakeDb((_text, params) =>
    JSON.stringify(params).includes(erased) ? [tombstone(erased)] : [],
  );
  const captured = await captureBodies(fake.db, 's', [body('gone')]);
  assert.deepEqual(captured, [{ digest: erased, erased: true }]);
  assert.deepEqual(fake.inserted, []);
  assert.deepEqual(await storeResult(fake.db, 's', body('gone')), {
    digest: erased,
    erased: true,
  });

  const mixed = fakeDb((_text, params) =>
    params.some((p) => Array.isArray(p) && p.includes(erased))
      ? [tombstone(erased)]
      : [],
  );
  const both = await captureBodies(mixed.db, 's', [body('gone'), body('kept')]);
  assert.deepEqual(
    both.map((c) => c.erased),
    [true, false],
  );
  assert.deepEqual(
    mixed.inserted.map((r) => r.digest),
    [digestOf('kept')],
  );
});

test('inputsLive: all live, one erased, one missing', async () => {
  const check = (rows: Rows) =>
    inputsLive(fakeDb(() => rows).tx, 's', ['a', 'b', 'a']);
  assert.equal(await check([{ erased: false }, { erased: false }]), true);
  assert.equal(await check([{ erased: false }, { erased: true }]), false);
  await assert.rejects(check([{ erased: false }]), CorruptContentError);
});

const unreserved = {
  attemptId: 'a',
  storyId: 's',
  stepId: 'step-1',
  try: 1,
  turnId: 't',
  reason: 'wire-unstable',
  inputManifest: { inputs: [] },
} as const;

test('an unreserved step is inserted failed with an ordinal from the attempt and no Usage ids', async () => {
  const fake = fakeDb(() => []);
  assert.deepEqual(await recordUnreservedStep(fake.tx, unreserved), {
    status: 'failed',
    reason: 'wire-unstable',
  });
  const [insert] = writes(fake.statements);
  assert.match(insert!, /next_event_ordinal \+ 1/);
  assert.doesNotMatch(insert!, /usage_attempt_id|physical_dispatch_key/);
});

test('an existing try is returned unchanged and consumes no ordinal', async () => {
  const fake = fakeDb(() => [{ status: 'reserved', reason: null }]);
  assert.deepEqual(await recordUnreservedStep(fake.tx, unreserved), {
    status: 'reserved',
    reason: null,
  });
  assert.deepEqual(writes(fake.statements), []);
});

const recovery = {
  storyId: 's',
  attemptId: 'a',
  executorRef: 'run-1',
  stepId: 'step-1',
};

async function recover(
  step: Record<string, unknown> | undefined,
  content: Rows = [],
  executor = 'run-1',
) {
  const fake = fakeDb((text) => {
    if (text.includes('executor_ref')) return [{ executor_ref: executor }];
    if (text.includes('from story_play_step'))
      return step === undefined
        ? []
        : [
            {
              logical_attempt_id: '2',
              reason: null,
              result_digest: null,
              usage_summary: null,
              ...step,
            },
          ];
    return text.includes('with recursive') ? content : [];
  });
  const result = await recoverStep(fake.db, recovery);
  assert.deepEqual(writes(fake.statements), []);
  return result;
}

test('recoverStep classifies absent, unsent, unknown and terminal rows without writing', async () => {
  assert.deepEqual(await recover(undefined), { kind: 'absent' });
  assert.deepEqual(await recover({ status: 'reserved' }), {
    kind: 'unsent',
    try: 2,
  });
  for (const status of ['dispatched', 'unknown'])
    assert.deepEqual(await recover({ status }), { kind: 'unknown', try: 2 });
  assert.deepEqual(await recover({ status: 'refused', reason: 'policy' }), {
    kind: 'terminal',
    try: 2,
    status: 'refused',
    reason: 'policy',
    usageSummary: null,
  });
  assert.deepEqual(
    await recover({ status: 'failed', reason: 'content-erased' }),
    { kind: 'content-erased', try: 2 },
  );
});

test('recoverStep returns a live result body and reads an erased one as content-erased', async () => {
  const text = 'the answer';
  const { full } = await prepareContent({ text });
  const digest = digestOf(text);
  const row = {
    target: digest,
    digest,
    base_digest: null,
    encoding: full!.encoding,
    payload: full!.payload,
    erased_at: null,
    lvl: 0,
  };
  const answer = { status: 'answer', result_digest: digest };
  const live = await recover(answer, [row]);
  assert.equal(live.kind === 'terminal' && live.result, text);
  assert.deepEqual(
    await recover(answer, [{ ...row, payload: null, erased_at: 'x' }]),
    { kind: 'content-erased', try: 2 },
  );
});

test('recoverStep refuses a foreign executor', async () => {
  await assert.rejects(
    recover({ status: 'reserved' }, [], 'run-2'),
    AuthorityDenied,
  );
});
