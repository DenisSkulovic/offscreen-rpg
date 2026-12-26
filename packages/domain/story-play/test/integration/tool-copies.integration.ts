// Specification: two copies of one tool call that run at the same time are answered and recorded as
// one (SP-249). Both copies wait for the story's lock, which a connection of its own holds, so both
// have run the tool before either records it; the wait is observed, never slept.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, it } from 'vitest';
import { z } from 'zod';
import type { LocalToolBinding } from '@offscreen/agents/composition';
import { storedTextId } from '../../src/story/stored-text.rules.js';
import { ToolCallService } from '../../src/writing/turn/tool-calls/tool-call.service.js';
import { partsOf } from '../fixtures/parts.js';
import { provision, type Harness } from '../fixtures/harness.js';
import { holdStory } from '../fixtures/story-lock.js';

let h: Harness;
beforeAll(async () => {
  h = await provision();
});
afterAll(async () => {
  await h.cleanup();
});

/** A story with an attempt admitted and not run. */
async function admitted() {
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, 1);
  const maximum = await h.maximumFor(owner, storyId);
  await h.play.choose(owner, { storyId, passage: 1, option: 0, maximum });
  const attemptId = h.started.at(-1);
  assert.ok(attemptId !== undefined);
  const [step] = await h.rows<{ step_id: string }>(
    'select step_id from story_attempt where id = $1',
    [attemptId],
  );
  assert.ok(step !== undefined);
  return { storyId, attemptId, stepId: step.step_id };
}

type Attempt = Awaited<ReturnType<typeof admitted>>;

/** One copy of the call: a service of its own, as another Worker has, over this run of the tool. */
function copy(
  { storyId, attemptId, stepId }: Attempt,
  kind: LocalToolBinding['kind'],
  invoke: LocalToolBinding['invoke'],
) {
  const { calls, texts, access } = partsOf(h.internals.config);
  const tool: LocalToolBinding = {
    name: 'write_file',
    kind,
    definition: { description: 'writes', inputSchema: z.object({}) },
    invoke,
  };
  const running = {
    attemptId,
    storyId,
    stepId,
    kind: 'continuation' as const,
    mode: 'scripted' as const,
    actorId: 'actor',
    operationId: 'operation',
    executionRef: `execution-${attemptId}`,
    startedAt: h.clock.now(),
    capMicrousd: 0,
  };
  const service = new ToolCallService(
    [{ bind: () => Promise.resolve([tool]) }],
    calls,
    texts,
    access,
    { announceSilently: () => Promise.resolve() },
    {
      readOwned: () => Promise.resolve(running),
      hasSealed: () => Promise.resolve(false),
      stopIfWithdrawn: () => Promise.resolve(),
    },
  );
  return async () => {
    const { outcome } = await service.answerCall(
      {
        attemptId,
        executionRef: running.executionRef,
        scope: {
          own: { collectionId: storyId, edition: 0 },
          references: [],
          skillVersionIds: [],
          nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
          mode: 'scripted',
        },
        call: {
          ordinal: 1,
          toolName: 'write_file',
          toolCallId: 'c1',
          effectKey: 'k',
          input: {},
        },
        filesRead: [],
      },
      new AbortController().signal,
    );
    return outcome;
  };
}

const answering =
  (output: string): LocalToolBinding['invoke'] =>
  () =>
    Promise.resolve({
      outcome: { kind: 'ok', output },
      disposition: { kind: 'known-no-effect' },
    });

it('SP-249 two copies that change nothing are both answered with the result recorded first', async () => {
  const attempt = await admitted();
  const first = copy(attempt, 'read', answering('first'));
  const second = copy(attempt, 'read', answering('second'));
  const held = await holdStory(h, attempt.storyId);
  const firstAnswer = first();
  await h.waitUntilBlocked();
  const secondAnswer = second();
  await h.waitUntilBlocked(2);
  await held.finish();

  assert.deepEqual(await Promise.all([firstAnswer, secondAnswer]), [
    { kind: 'ok', output: 'first' },
    { kind: 'ok', output: 'first' },
  ]);
});

it('SP-249 a copy that is refused while the other commits leaves the record to the committed one', async () => {
  const attempt = await admitted();
  const { workspace } = partsOf(h.internals.config);
  const writing = copy(attempt, 'write', async () => {
    await workspace.commit(
      {
        ...attempt,
        effectKey: 'k',
        tool: 'write_file',
        inputDigest: '0'.repeat(64),
      },
      [],
    );
    return {
      outcome: { kind: 'ok', output: 'written' },
      disposition: { kind: 'known-applied', receiptRef: 'k' },
    };
  });
  const refused = copy(attempt, 'write', () =>
    Promise.resolve({
      outcome: { kind: 'recoverable', code: 'file-exists' },
      disposition: { kind: 'known-no-effect' },
    }),
  );
  // The commit waits first, the refused copy behind it: it records between the commit and the
  // committed copy's own record.
  const held = await holdStory(h, attempt.storyId);
  const written = writing();
  await h.waitUntilBlocked();
  const late = refused();
  await h.waitUntilBlocked(2);
  await held.finish();

  assert.deepEqual(await written, { kind: 'ok', output: 'written' });
  const replayed = copy(attempt, 'write', answering('never run'));
  assert.deepEqual(await replayed(), { kind: 'ok', output: 'written' });
  assert.equal((await late).kind, 'ok');
});

it('SP-249 a committed copy that records after a refused one puts its result on the record', async () => {
  const attempt = await admitted();
  const refused = copy(attempt, 'write', () =>
    Promise.resolve({
      outcome: { kind: 'recoverable', code: 'invalid-proposal' },
      disposition: { kind: 'known-no-effect' },
    }),
  );
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  // As a submission: its commit makes no record of its own.
  const committing = copy(attempt, 'write', async () => {
    await gate;
    return {
      outcome: { kind: 'ok', output: 'sealed' },
      disposition: { kind: 'known-applied', receiptRef: 'k' },
    };
  });
  const sealed = committing();
  await refused();
  release();

  assert.deepEqual(await sealed, { kind: 'ok', output: 'sealed' });
  const replayed = copy(attempt, 'write', answering('never run'));
  assert.deepEqual(await replayed(), { kind: 'ok', output: 'sealed' });
});

const cancelled: LocalToolBinding['invoke'] = () =>
  Promise.resolve({
    outcome: { kind: 'cancelled', effect: 'none' },
    disposition: { kind: 'known-no-effect' },
  });

it('SP-57 a call whose first copy was cancelled from outside runs again, a read and a write alike', async () => {
  for (const kind of ['read', 'write'] as const) {
    const attempt = await admitted();
    await assert.rejects(copy(attempt, kind, cancelled));
    const again = copy(attempt, kind, answering(kind));
    assert.deepEqual(await again(), { kind: 'ok', output: kind });
  }
});

it('SP-57 a call whose first copy failed before its effect leaves no record and runs again', async () => {
  for (const kind of ['read', 'write'] as const) {
    const attempt = await admitted();
    const failing = copy(attempt, kind, () =>
      Promise.resolve({
        outcome: { kind: 'failed', code: 'operation-error', effect: 'none' },
        disposition: { kind: 'known-no-effect' },
      }),
    );
    await assert.rejects(failing, /failed before it had any effect/);
    assert.deepEqual(
      await h.rows('select 1 from story_tool_call where attempt_id = $1', [
        attempt.attemptId,
      ]),
      [],
    );
    const again = copy(attempt, kind, answering(kind));
    assert.deepEqual(await again(), { kind: 'ok', output: kind });
  }
});

it('SP-57 a read recorded without a result is run again, and the result it then has is kept', async () => {
  const attempt = await admitted();
  const failing = copy(attempt, 'read', () =>
    Promise.resolve({
      outcome: { kind: 'failed', code: 'gone', effect: 'none' },
      disposition: { kind: 'known-no-effect' },
    }),
  );
  await failing();
  const live = copy(attempt, 'read', answering('file text'));
  assert.deepEqual(await live(), { kind: 'ok', output: 'file text' });
  const replayed = copy(attempt, 'read', answering('never run'));
  assert.deepEqual(await replayed(), { kind: 'ok', output: 'file text' });
});

it('SP-57 a result saved over a row recorded as never run meanwhile is not dropped', async () => {
  const attempt = await admitted();
  const { calls, texts, access } = partsOf(h.internals.config);
  const identity = { ...attempt, effectKey: 'k', tool: 'write_file' };
  const digest = '0'.repeat(64);
  await calls.saveNotInvoked(attempt, [
    { effectKey: 'k', tool: 'write_file', inputDigest: digest },
  ]);
  const prepared = await texts.prepareText('the result');
  await access.inTransaction(async (tx) => {
    const resultTextId = storedTextId(
      attempt.storyId,
      await texts.putTexts(tx, attempt.storyId, [prepared]),
    );
    await calls.save(tx, {
      ...identity,
      inputDigest: digest,
      state: 'applied',
      resultTextId,
    });
  });
  const row = await calls.find(attempt.attemptId, 'k');
  assert.equal(row?.state, 'applied');
  assert.ok(row.resultTextId !== null);
});

it('SP-250 calls that never ran are kept once, however often they are recorded', async () => {
  const attempt = await admitted();
  const { calls } = partsOf(h.internals.config);
  const unrun = [
    { effectKey: 's1:c0', tool: 'unknown', inputDigest: '0'.repeat(64) },
  ];
  await calls.saveNotInvoked(attempt, unrun);
  await calls.saveNotInvoked(attempt, unrun);
  assert.deepEqual(
    await h.rows(
      'select effect_key, state from story_tool_call where attempt_id = $1',
      [attempt.attemptId],
    ),
    [{ effect_key: 's1:c0', state: 'not_invoked' }],
  );
});
