import { expect, test } from 'vitest';
import { native, proposal, text } from '../../../test/fixtures/native.js';
import {
  describeUnsent,
  findRefusalBeforeSend,
  toSentOutcome,
  toUnsentOutcome,
  withUsage,
} from './step-outcome.rules.js';
import type { SentStep } from './step-outcome.rules.js';
import type { NativeResult, StepObservation } from './step-result.types.js';

const CANCELLED = { kind: 'cancelled', code: 'caller_abort' };
const LATE = { kind: 'failed', code: 'deadline_exhausted' };
const UNTOLD = { kind: 'unknown', code: 'quantity_invalid' };
const UNCLEAN = { kind: 'unknown', code: 'cleanup_unconfirmed' };
const CAUSES = [undefined, 'caller_abort', 'deadline_exhausted'] as const;

const ANSWER: StepObservation = {
  kind: 'answer',
  text: 'x',
  responseMessages: [],
};
const PROPOSALS: StepObservation = {
  kind: 'proposals',
  calls: [],
  responseMessages: [],
};
const MALFORMED = Object.assign(native(), { toolCalls: 'none' });
const FAILED: StepObservation = { kind: 'failed', code: 'native_error' };

/** A provider failure with a usable token total. */
function makeFailure(changes: object = {}): NativeResult {
  return Object.assign<NativeResult, object>(
    {
      kind: 'error',
      transient: false,
      quantity: { state: 'known', value: 1 },
      cost: { state: 'absent' },
      cleanup: 'confirmed',
    },
    changes,
  );
}

const REFUSED_ACCOUNT = makeFailure({
  accountRefusal: 'key_rejected',
  quantity: { state: 'absent' },
});

/** What a step with tools comes to when the native call returned `result`. */
function judge(result: NativeResult, changes: Partial<SentStep> = {}) {
  return toSentOutcome(
    { tools: {} },
    {
      sent: { threw: false, native: result },
      effectIds: [],
      cause: undefined,
      ...changes,
    },
  );
}

test.each(
  CAUSES.flatMap((cause) => [
    { reply: 'answer', native: text('x'), cause },
    { reply: 'empty answer', native: text(''), cause },
    { reply: 'set of proposals', native: proposal(), cause },
    { reply: 'failure', native: makeFailure(), cause },
  ]),
)(
  'MOD-17 MOD-18 the $reply of a step stopped by $cause is unknown and possibly sent while its cleanup is unconfirmed',
  ({ native: reply, cause }) => {
    const outcome = judge({ ...reply, cleanup: 'unconfirmed' }, { cause });

    expect(outcome.result).toStrictEqual(UNCLEAN);
    expect(outcome.possiblySent).toBe(true);
    expect(outcome.cleanup).toBe('unconfirmed');
  },
);

test.each(
  CAUSES.flatMap((cause) => [
    { code: 'native_threw', sent: { threw: true } as const, cause },
    { code: 'native_hung', sent: 'hung' as const, cause },
    {
      code: 'native_malformed',
      sent: { threw: false, native: MALFORMED } as const,
      cause,
    },
  ]),
)(
  'MOD-17 MOD-115 a call that ended as $code is unknown and possibly sent, though stopped by $cause',
  ({ code, sent, cause }) => {
    const outcome = judge(text('x'), { sent, cause });

    expect(outcome.result).toStrictEqual({ kind: 'unknown', code });
    expect(outcome.possiblySent).toBe(true);
    expect(outcome.cleanup).toBe('unconfirmed');
  },
);

test.each(
  (['absent', 'unresolved'] as const).flatMap((state) => [
    { reply: 'an empty answer', native: text(''), state, cause: undefined },
    { reply: 'a failure', native: makeFailure(), state, cause: undefined },
    {
      reply: 'an aborted answer',
      native: text('x'),
      state,
      cause: 'caller_abort' as const,
    },
    {
      reply: 'a late answer',
      native: text('x'),
      state,
      cause: 'deadline_exhausted' as const,
    },
  ]),
)(
  'MOD-116 $reply whose token total is $state is unknown',
  ({ native: reply, state, cause }) => {
    const { result } = judge({ ...reply, quantity: { state } }, { cause });

    expect(result).toStrictEqual(UNTOLD);
  },
);

test.each([{ state: 'unresolved' }, { state: 'absent' }] as const)(
  'MOD-59 a complete reply is accepted though its token total and its cost are $state',
  (unknown) => {
    const { result } = judge(text('x', { quantity: unknown, cost: unknown }));

    expect(result).toMatchObject({ kind: 'answer', text: 'x' });
  },
);

test.each([
  { id: 'aborted', cause: 'caller_abort' as const, result: CANCELLED },
  { id: 'late', cause: 'deadline_exhausted' as const, result: LATE },
])(
  'MOD-16 MOD-56 an answer completed when the step was $id is $result.kind, never accepted',
  ({ cause, result }) => {
    const outcome = judge(text('x'), { cause });

    expect(outcome.result).toStrictEqual(result);
    expect(outcome.possiblySent).toBe(true);
  },
);

test.each([
  { given: 'a failure', native: makeFailure(), code: 'native_error' },
  {
    given: 'a transient failure',
    native: makeFailure({ transient: true }),
    code: 'transient',
  },
  { given: 'an empty answer', native: text(''), code: 'empty_answer' },
])(
  'MOD-17 MOD-105 $given with a token total fails the step as $code, possibly sent',
  ({ native: reply, code }) => {
    const { result, possiblySent } = judge(reply);

    expect(result).toStrictEqual({ kind: 'failed', code });
    expect(possiblySent).toBe(true);
  },
);

test('MOD-55 a call in a step without tools is refused, possibly sent', () => {
  const { result, possiblySent } = toSentOutcome(
    {},
    {
      sent: { threw: false, native: proposal() },
      effectIds: [],
      cause: undefined,
    },
  );

  expect(result).toStrictEqual({
    kind: 'refused',
    code: 'final_only_proposal',
  });
  expect(possiblySent).toBe(true);
});

test.each([
  {
    observation: ANSWER,
    tokens: { input: 0, output: 3 },
    usage: { inputTokens: 0, outputTokens: 3 },
  },
  { observation: ANSWER, tokens: { input: 4 }, usage: { inputTokens: 4 } },
  { observation: ANSWER, tokens: { output: 3 }, usage: { outputTokens: 3 } },
  { observation: PROPOSALS, tokens: { input: 1 }, usage: { inputTokens: 1 } },
])(
  'MOD-19 MOD-37 MOD-117 the $observation.kind of a reply with the counts $tokens carries $usage',
  ({ observation, tokens, usage }) => {
    const counted = withUsage(observation, tokens);

    expect(counted).toStrictEqual({ ...observation, usage });
  },
);

test.each([
  { observation: ANSWER, tokens: { cachedInput: 1 } },
  { observation: FAILED, tokens: { input: 1 } },
])(
  'MOD-37 the $observation.kind of a reply with the counts $tokens carries none',
  ({ observation, tokens }) => {
    const counted = withUsage(observation, tokens);

    expect(counted).toBe(observation);
  },
);

test('MOD-21 MOD-41 MOD-120 the evidence is the ids, counts, cost and finish reason the reply stated', () => {
  const tokens = { input: 4, output: 3, cachedInput: 2, reasoning: 1 };
  const cost = { state: 'known', value: '0.000123' } as const;

  const outcome = judge(text('x', { tokens, cost }), {
    effectIds: ['gen-1', 'gen-2'],
  });

  expect(outcome.evidence).toStrictEqual({
    effectIds: ['gen-1', 'gen-2'],
    usage: tokens,
    cost: '0.000123',
    finishReason: 'stop',
  });
  expect(outcome.cleanup).toBe('confirmed');
});

test.each([
  {
    given: 'a refused response',
    native: makeFailure({ status: 429 }),
    evidence: { effectIds: [], usage: {}, status: 429 },
  },
  {
    given: 'a failure without a response',
    native: makeFailure(),
    evidence: { effectIds: [], usage: {} },
  },
  {
    given: 'a reply whose cost cannot be read',
    native: text('x', { cost: { state: 'unresolved' } }),
    evidence: { effectIds: [], usage: {}, finishReason: 'stop' },
  },
])(
  'MOD-117 MOD-121 MOD-122 MOD-123 the evidence of $given states only $evidence',
  ({ native: reply, evidence }) => {
    const outcome = judge(reply);

    expect(outcome.evidence).toStrictEqual(evidence);
  },
);

test('MOD-21 MOD-115 the evidence of a call that threw has no fact but the ids seen', () => {
  const outcome = judge(text('x'), {
    sent: { threw: true },
    effectIds: ['gen-1'],
  });

  expect(outcome.evidence).toStrictEqual({ effectIds: ['gen-1'], usage: {} });
});

test('MOD-17 an unsent outcome states so and carries no evidence', () => {
  const result = { kind: 'refused', code: 'not_sent' } as const;

  const outcome = toUnsentOutcome(result);

  expect(outcome).toStrictEqual({
    result,
    possiblySent: false,
    cleanup: 'confirmed',
  });
});

test.each([
  { aborted: true, deadlineAt: 10, result: CANCELLED },
  { aborted: true, deadlineAt: 1, result: CANCELLED },
  { aborted: false, deadlineAt: 5, result: { ...LATE, kind: 'refused' } },
  { aborted: false, deadlineAt: 4, result: { ...LATE, kind: 'refused' } },
  { aborted: false, deadlineAt: 6, result: undefined },
])(
  'MOD-57 MOD-110 MOD-112 at 5, a step with aborted $aborted and the deadline $deadlineAt is stopped before the send with $result',
  ({ aborted, deadlineAt, result }) => {
    const refusal = findRefusalBeforeSend(aborted, deadlineAt, 5);

    expect(refusal).toStrictEqual(result);
  },
);

test.each([
  {
    cause: undefined,
    asked: true,
    result: { kind: 'refused', code: 'permit_refused' },
  },
  {
    cause: undefined,
    asked: false,
    result: { kind: 'refused', code: 'not_sent' },
  },
  { cause: 'caller_abort' as const, asked: true, result: CANCELLED },
  {
    cause: 'deadline_exhausted' as const,
    asked: false,
    result: { ...LATE, kind: 'refused' },
  },
])(
  'MOD-110 MOD-111 MOD-114 an unsent step stopped by $cause, with a permit asked $asked, is $result.kind as $result.code',
  ({ cause, asked, result }) => {
    const described = describeUnsent(cause, asked);

    expect(described).toStrictEqual(result);
  },
);

test.each([
  { cause: 'caller_abort', cleanup: 'confirmed', result: UNTOLD },
  { cause: 'deadline_exhausted', cleanup: 'confirmed', result: UNTOLD },
  { cause: undefined, cleanup: 'unconfirmed', result: UNTOLD },
] as const)(
  'MOD-188 a refused account of a step stopped by $cause with $cleanup cleanup is told as MOD-16, MOD-18, MOD-56 and MOD-116 tell it',
  ({ cause, cleanup, result }) => {
    const outcome = judge({ ...REFUSED_ACCOUNT, cleanup }, { cause });

    expect(outcome.result).toStrictEqual(result);
  },
);

test('MOD-188 a refused account of a step that nothing stopped is refused with its reason, although it states no token count', () => {
  const outcome = judge(REFUSED_ACCOUNT);

  expect(outcome.result).toStrictEqual({
    kind: 'refused',
    code: 'account_refused',
    reason: 'key_rejected',
  });
  expect(outcome.possiblySent).toBe(true);
});
