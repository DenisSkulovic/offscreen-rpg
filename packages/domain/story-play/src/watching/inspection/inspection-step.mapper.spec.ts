// Specification: what an inspected step shows of its records (SP-140). Calls, expense, coverage
// and lost texts are proved in inspection.service.spec.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { listTextIds, toInspectionSteps } from './inspection-step.mapper.js';
import type { Records } from './inspection.types.js';

type Step = Records['steps'][number];
type Attempt = Records['attempts'][number];

const step = (id: string, rest: Partial<Step> = {}): Step => ({
  id,
  storyId: 's',
  base: 0,
  kind: 'opening',
  configurationRevision: 7,
  capture: {},
  publishedPassage: null,
  setupNumber: null,
  createdAt: '',
  ...rest,
});
const attempt = (
  id: string,
  stepId: string,
  rest: Partial<Attempt> = {},
): Attempt => ({
  id,
  storyId: 's',
  stepId,
  number: 1,
  state: 'failed',
  failureReason: null,
  actorId: 'u',
  operationId: id,
  executionRef: null,
  capMicrousd: 1,
  startDeadline: '',
  startedAt: null,
  cancelRequestedAt: null,
  proposal: null,
  recoveryExaminedAt: '',
  createdAt: '',
  updatedAt: '',
  ...rest,
});
const revision = (
  path: string,
  number: number,
  textId: string | null,
): Records['revisions'][number] => ({
  storyId: 's',
  stepId: 'one',
  path,
  revision: number,
  textId,
  attemptId: 'x',
  deleted: textId === null,
  toolCallKey: `${path}${String(number)}`,
  createdAt: '',
});
const tool = (attemptId: string, state: string): Records['tools'][number] => ({
  scopeId: 's',
  turnId: attemptId,
  effectKey: 'e',
  sequence: 1,
  tool: 'submit',
  inputDigest: '',
  resultTextId: null,
  state,
  createdAt: '',
});
const records = (given: Partial<Records>): Records => ({
  mode: 'scripted',
  steps: [step('one')],
  attempts: [],
  calls: [],
  tools: [],
  revisions: [],
  passages: [],
  prepared: new Map(),
  setups: [],
  expenses: new Map(),
  ...given,
});
const texts = new Map(
  ['a', 'b'].map((id) => [id, { id, state: 'present' as const, text: id }]),
);

it('SP-140 the texts to read are those the calls and revisions name', () => {
  const call = {
    attemptId: 'x',
    inputTextId: 'in',
    resultTextId: null,
    inputs: null,
  };
  assert.deepEqual(
    listTextIds(
      records({
        calls: [call, { ...call, resultTextId: 'out' }],
        revisions: [revision('p', 1, null), revision('p', 2, 'r')],
      }),
    ),
    ['in', 'in', 'out', 'r'],
  );
});

it('SP-140 each step shows only its own attempts and their tool calls', () => {
  const [one, two] = toInspectionSteps(
    records({
      steps: [step('one'), step('two')],
      attempts: [attempt('x', 'one'), attempt('y', 'two')],
      tools: [tool('y', 'unknown')],
    }),
    texts,
  );
  assert.deepEqual(
    one?.attempts.map((a) => [a.attemptId, a.toolCalls]),
    [['x', []]],
  );
  assert.deepEqual(
    two?.attempts.map((a) => [a.attemptId, a.toolCalls]),
    [['y', [{ name: 'submit', state: 'unknown' }]]],
  );
  assert.deepEqual(two.workspace, []);
});

it('SP-140 each attempt gives its state, and a failed one why it failed', () => {
  const [shown] = toInspectionSteps(
    records({
      attempts: [
        attempt('x', 'one', { failureReason: 'deadline' }),
        attempt('y', 'one', { state: 'running' }),
      ],
    }),
    texts,
  );
  assert.deepEqual(
    shown?.attempts.map((a) => [a.state, a.failure]),
    [
      ['failed', 'deadline'],
      ['running', null],
    ],
  );
});

it('SP-140 a tool call state outside the closed set is an error', () => {
  assert.throws(
    () =>
      toInspectionSteps(
        records({
          attempts: [attempt('x', 'one')],
          tools: [tool('x', 'done')],
        }),
        texts,
      ),
    /unknown tool call state done/,
  );
});

it('SP-140 SP-85 only the published attempt shows published files', () => {
  const proposal = { publish: [{ path: 'a.md' }] };
  const [shown] = toInspectionSteps(
    records({
      steps: [step('one', { publishedPassage: 1 })],
      attempts: [
        attempt('x', 'one', { proposal }),
        attempt('y', 'one', { proposal, state: 'published' }),
      ],
      passages: [{ number: 1, edition: 3 }],
    }),
    texts,
  );
  assert.deepEqual(
    shown?.attempts.map((a) => a.published),
    [[], [{ path: 'a.md', version: 3 }]],
  );
});

it('SP-140 a revision differs from the one before it of the same file, and a removed file is empty', () => {
  const [shown] = toInspectionSteps(
    records({
      revisions: [
        revision('p', 1, 'a'),
        revision('q', 1, 'b'),
        revision('p', 2, null),
      ],
    }),
    texts,
  );
  assert.deepEqual(
    shown?.workspace.map((w) => [w.path, w.text, w.diff]),
    [
      ['p', 'a', [{ kind: 'added', line: 'a' }]],
      ['q', 'b', [{ kind: 'added', line: 'b' }]],
      ['p', '', [{ kind: 'removed', line: 'a' }]],
    ],
  );
});

it('SP-140 a step shows the profile it captured and whether it wrote with its own prompt', () => {
  const capture = {
    profile: { profileId: 'p', revision: 2 },
    ownStorytellerPrompt: true,
  };
  assert.deepEqual(
    toInspectionSteps(
      records({ steps: [step('one', { capture }), step('two')] }),
      texts,
    ).map((s) => s.configuration),
    [
      {
        revision: 7,
        profile: { id: 'p', revision: 2 },
        ownStorytellerPrompt: true,
      },
      { revision: 7, profile: null, ownStorytellerPrompt: false },
    ],
  );
});

it('SP-375 a setup step shows what it published, at the edition of its own setup', () => {
  const proposal = { publish: [{ file: 'a.md', path: 'a.md' }] };
  const published = { proposal, state: 'published' } as const;
  const steps = toInspectionSteps(
    records({
      steps: [
        step('one', { kind: 'setup', setupNumber: 1 }),
        step('two', { kind: 'setup', setupNumber: 2 }),
      ],
      attempts: [
        attempt('x', 'one', published),
        attempt('y', 'two', published),
      ],
      setups: [
        { number: 1, edition: 1 },
        { number: 2, edition: 2 },
      ],
    }),
    texts,
  );
  assert.deepEqual(
    steps.map(({ attempts }) => attempts[0]?.published),
    [[{ path: 'a.md', version: 1 }], [{ path: 'a.md', version: 2 }]],
  );
});

it('SP-448 a setup step without an attempt says that it was prepared and shows what it published', () => {
  const prepared = { published: [{ path: 'keeper.md', version: 1 }] };
  const [shown] = toInspectionSteps(
    records({
      steps: [step('one', { kind: 'setup', setupNumber: 1 })],
      prepared: new Map([['one', prepared]]),
    }),
    texts,
  );
  assert.deepEqual(shown?.prepared, prepared);
  assert.deepEqual(shown.attempts, []);
});

it('SP-488 each call shows what its record keeps of what it was sent with, and that nothing was recorded where it keeps nothing', () => {
  const inputs = {
    instructions: { fixed: 'f', profile: 'r' },
    model: 'm',
    tools: [{ name: 'submit', digest: 'd' }],
    output: 'o',
    settings: { max_tokens: 9, provider: { only: ['host'] } },
  };
  const call = { attemptId: 'x', inputTextId: 'a', resultTextId: null };
  const [shown] = toInspectionSteps(
    records({
      attempts: [attempt('x', 'one')],
      calls: [
        { ...call, inputs },
        { ...call, inputs: null },
      ],
    }),
    texts,
  );
  assert.deepEqual(
    shown?.attempts[0]?.calls.map((c) => c.sentWith),
    [inputs, null],
  );
});
