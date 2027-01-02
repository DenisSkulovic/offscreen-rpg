// Specification: the trace of an ended attempt, made of its stored records: its children (SP-481),
// its times (SP-482) and what becomes of a label that no list knows (SP-485).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  at,
  endedRecords,
  modelCallRow,
  msAt,
  PROFILE,
  usageAttempt,
} from '../../test/fixtures/ended-attempt.js';
import { routes } from '../../test/fixtures/illustration-config.js';
import { ATTEMPT, STORY } from '../../test/fixtures/illustration-fixtures.js';
import { toAttemptTrace } from './attempt-trace.mapper.js';
import { listBookedNames } from './attempt-trace.rules.js';

type Given = NonNullable<Parameters<typeof endedRecords>[0]>;

const names = listBookedNames(routes);

const traced = (given: Given = {}) => {
  const { children = [], ...attempt } = toAttemptTrace(
    endedRecords(given),
    names,
  );
  return { attempt, children };
};

/** When each span starts and ends, in seconds after the attempt began. */
const seconds = (given: Given) => {
  const { attempt, children } = traced(given);
  return [attempt, ...children].map(({ startedAtMs, endedAtMs }) => [
    (startedAtMs - msAt(0)) / 1000,
    (endedAtMs - msAt(0)) / 1000,
  ]);
};

it('SP-481 a published attempt says what it was, and each of its model calls what it came to', () => {
  const { attempt, children } = traced();
  const ids = { 'session.id': STORY, 'offscreen.story.attempt.id': ATTEMPT };
  assert.deepEqual(attempt, {
    name: 'storyteller attempt',
    startedAtMs: msAt(0),
    endedAtMs: msAt(10),
    failed: false,
    attributes: {
      ...ids,
      'offscreen.story.step.id': endedRecords().ended.step.id,
      'offscreen.story.step.kind': 'opening',
      'offscreen.story.mode': 'scripted',
      'offscreen.story.attempt.number': 2,
      'offscreen.story.attempt.outcome': 'published',
      'offscreen.story.attempt.reason': undefined,
      'offscreen.story.model_calls': 1,
      'offscreen.input.profile': PROFILE,
    },
  });
  assert.deepEqual(children, [
    {
      name: 'model call',
      startedAtMs: msAt(2),
      endedAtMs: msAt(4),
      failed: false,
      attributes: {
        ...ids,
        'llm.model_name': 'scripted/model',
        'llm.provider': 'scripted',
        'llm.token_count.prompt': 100,
        'llm.token_count.completion': 20,
        'llm.token_count.total': 120,
        'llm.token_count.prompt_details.cache_read': 40,
        'llm.token_count.completion_details.reasoning': 5,
        'offscreen.usage.cost_microusd': 1500,
        'offscreen.usage.cost_basis': 'reported',
        'offscreen.model_call.state': 'accepted',
        'offscreen.model_call.stop_reason': 'tool-calls',
        'offscreen.model_call.ordinal': 1,
        'offscreen.model_call.try': 1,
      },
    },
  ]);
});

it('SP-481 a failed attempt and a call that was not accepted are errors', () => {
  const { attempt, children } = traced({
    ending: { outcome: 'failed', reason: 'deadline' },
    modelCalls: [modelCallRow({ state: 'settled' }), modelCallRow()],
  });
  assert.equal(attempt.failed, true);
  assert.equal(
    attempt.attributes['offscreen.story.attempt.reason'],
    'deadline',
  );
  assert.deepEqual(
    children.map(({ failed }) => failed),
    [true, false],
  );
});

it('SP-481 a model call is joined to its own attempt in Usage, and has no model, supplier or cost without one', () => {
  const { children } = traced({
    modelCalls: [
      modelCallRow({ usageAttemptId: 'usage-2' }),
      modelCallRow({ ordinal: 2, usageAttemptId: null, tokens: { input: 1 } }),
    ],
    attempts: [
      usageAttempt({ costMicrousd: 1n }),
      usageAttempt({ attemptId: 'usage-2', costMicrousd: 2n }),
    ],
  });
  const [joined, alone] = children.map(({ attributes }) => attributes);
  assert.equal(joined?.['offscreen.usage.cost_microusd'], 2);
  for (const name of [
    'llm.model_name',
    'llm.provider',
    'offscreen.usage.cost_microusd',
    'offscreen.usage.cost_basis',
    // A total of a count that is not known is not known.
    'llm.token_count.total',
  ]) {
    assert.equal(alone?.[name], undefined, name);
  }
});

it('SP-481 a step whose capture names no profile revision is traced without one', () => {
  for (const capture of [
    {},
    { profile: { profileId: 'p', revisionId: 'novelist' } },
  ]) {
    const { attributes } = traced({ capture }).attempt;
    assert.equal(attributes['offscreen.input.profile'], undefined);
  }
});

it('SP-482 a call is as long as its attempt in Usage, one that is still open has no length, and one that was settled later none either', () => {
  const model = (row: Partial<Parameters<typeof modelCallRow>[0]>, over = {}) =>
    seconds({
      modelCalls: [modelCallRow(row)],
      attempts: [usageAttempt(over)],
    })[1];
  assert.deepEqual(model({}), [2, 4]);
  assert.deepEqual(model({}, { endedAt: null }), [2, 2]);
  assert.deepEqual(
    model({ settledFromRecord: true }, { endedAt: at(7200) }),
    [2, 2],
  );
  // Reserved and released again: never authorized.
  assert.deepEqual(model({}, { authorizedAt: null, endedAt: at(3) }), [1, 3]);
  // Refused at its reservation: no attempt in Usage at all.
  assert.deepEqual(model({ usageAttemptId: null }), [1, 1]);
  // The two are read from different clocks; an end before the start would lose the whole tree.
  assert.deepEqual(model({}, { endedAt: at(1) }), [2, 2]);
});

it('SP-482 an attempt lasts from its beginning, or its admission when it never began, to its recorded end', () => {
  const attempt = (given: Given['attempt']) =>
    seconds({ ...(given && { attempt: given }) })[0];
  assert.deepEqual(attempt({}), [0, 10]);
  assert.deepEqual(attempt({ startedAt: null }), [-60, 10]);
  assert.deepEqual(attempt({ updatedAt: at(-1) }), [0, 0]);
});

it('SP-485 a model, a supplier and a stop reason that no list knows are other', () => {
  const { children } = traced({
    attempts: [usageAttempt({ item: 'new/model', provider: 'new' })],
    modelCalls: [modelCallRow({ stopReason: 'bored' })],
  });
  const [attributes] = children.map((child) => child.attributes);
  assert.equal(attributes?.['llm.model_name'], 'other');
  assert.equal(attributes['llm.provider'], 'other');
  assert.equal(attributes['offscreen.model_call.stop_reason'], 'other');
});
