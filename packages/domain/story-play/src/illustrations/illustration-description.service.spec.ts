// Specification: the one paid call that describes a scene, and what its result means for the picture
// (SP-350, SP-351, SP-353, SP-354, SP-357). The Library, Spending and the model are stubs.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { SpendingService } from '../spending/spending.service.js';
import { invoker, models } from '../../test/fixtures/writer-models.js';
import { DESCRIPTION_INSTRUCTIONS } from './illustration-description.rules.js';
import { IllustrationDescriptionService } from './illustration-description.service.js';

type CallModel = SpendingService['callModel'];
type Result = Awaited<ReturnType<CallModel>>;

const NOW = new Date('2026-06-01T12:00:00.000Z');
const CALL = {
  operationId: 'operation',
  execution: 'image-job:1',
  deadline: new Date('2026-06-01T12:08:00.000Z'),
};
const admit = () => Promise.resolve(true);
const SCENE = {
  storyId: 'story',
  passage: 4,
  mode: 'scripted' as const,
  premise: 'A ferry.',
  text: 'The rope jerks.',
  admit,
};
const accepted = (text: string): Result => ({
  kind: 'accepted',
  resultText: JSON.stringify({ kind: 'answer', text, responseMessages: [] }),
});

function describerOver(
  result: Result | Error,
  given: ConstructorParameters<
    typeof IllustrationDescriptionService
  >[2] = models,
) {
  const calls: Parameters<CallModel>[] = [];
  const read: unknown[][] = [];
  const service = new IllustrationDescriptionService(
    {
      readAroundPassage: (...asked) => {
        read.push(asked);
        return Promise.resolve([{ path: 'oda.md', text: 'A white braid.' }]);
      },
    },
    {
      callModel: (...asked) => {
        calls.push(asked);
        return result instanceof Error
          ? Promise.reject(result)
          : Promise.resolve(result);
      },
    },
    given,
    () => NOW,
  );
  const describe = (signal = new AbortController().signal) =>
    service.describe(SCENE, CALL, signal);
  return { describe, calls, read };
}

it('SP-313 SP-350 the accepted answer is what the generator is asked, never the passage', async () => {
  const run = describerOver(accepted('An old woman on a ferry.'));
  assert.equal(
    await run.describe(),
    'Illustration. An old woman on a ferry. No text or lettering in the picture.',
  );
});

it('SP-350 SP-351 SP-357 it is one call without tools on the operation of the picture, over the passage, its documents and its Story Prompt', async () => {
  const run = describerOver(accepted('A ferry.'));
  const { signal } = new AbortController();
  await run.describe(signal);
  assert.deepEqual(run.read, [['story', 4]]);
  assert.equal(run.calls.length, 1);
  const [spender, steps, call] = run.calls[0] ?? assert.fail('no call');
  assert.deepEqual(spender, {
    storyId: 'story',
    operationId: 'operation',
    executionRef: 'image-job:1',
  });
  assert.equal(steps, invoker);
  assert.equal(call.ordinal, 1);
  assert.equal(call.admit, admit);
  assert.deepEqual(call.route, models.scripted.route);
  assert.equal(call.quote, models.scripted.quote);
  assert.equal(call.prices, models.scripted.prices);
  assert.equal(call.deadline.toISOString(), '2026-06-01T12:01:30.000Z');
  const asked = {
    instructions: DESCRIPTION_INSTRUCTIONS,
    messages: [
      {
        role: 'user',
        content:
          'PREMISE:\nA ferry.\n\nLIBRARY:\n## oda.md\nA white braid.\n\n\n\nPASSAGE:\nThe rope jerks.',
      },
    ],
  };
  assert.deepEqual(call.request, {
    ...asked,
    maxOutputTokens: models.scripted.maxOutputTokens,
    abortSignal: signal,
  });
  assert.deepEqual(JSON.parse(call.inputText), asked);
});

it.each([
  'work_limit',
  'deadline',
  'model_failure',
  'cancelled',
  'paused',
] as const)(
  'SP-353 a call that ended without an answer (%s) gives no description',
  async (reason) => {
    const run = describerOver({ kind: 'failed', reason });
    assert.equal(await run.describe(), undefined);
  },
);

it.each(['held', 'released'] as const)(
  'SP-354 a call that is %s fails the submission, so that it is tried again',
  async (kind) => {
    await assert.rejects(describerOver({ kind }).describe(), new RegExp(kind));
  },
);

it('SP-354 a stop from outside is no end of the description: the submission is tried again', async () => {
  const run = describerOver({ kind: 'failed', reason: 'cancelled' });
  await assert.rejects(
    run.describe(AbortSignal.abort(new Error('the Worker stops'))),
    /the Worker stops/,
  );
});

it('SP-354 an answer that arrives while the Worker stops is left to the next try: the image could not be sent any more', async () => {
  const run = describerOver(accepted('A ferry.'));
  await assert.rejects(
    run.describe(AbortSignal.abort(new Error('the Worker stops'))),
    /the Worker stops/,
  );
});

it('SP-350 a mode this Worker has no model for is a defect, and nothing is read', async () => {
  const run = describerOver(accepted('A ferry.'), {});
  await assert.rejects(run.describe(), /no scripted route/);
  assert.deepEqual([run.read, run.calls], [[], []]);
});
