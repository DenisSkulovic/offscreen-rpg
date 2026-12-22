// Specification tests of the agent turn: AGT-1 to AGT-20, AGT-26 to AGT-38, AGT-44, AGT-46,
// AGT-67 and AGT-68 of REQUIREMENTS.md, through the public `./turn` entry only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runTurn } from '../../dist/turn/index.js';
import {
  DEADLINE,
  EDIT_TOOLS,
  LIMITS,
  SUBMIT_TOOLS,
  USAGE,
  answer,
  call,
  createAdmitted,
  createDefinition,
  createScriptedPorts,
  objectAnswer,
  ok,
  proposals,
} from '../fixtures/scripted-ports.mjs';

async function run({
  tools,
  terminal,
  definitionLimits,
  caps,
  admitted,
  ...rest
} = {}) {
  const { definition, ...script } = rest;
  const def =
    'definition' in rest
      ? definition
      : createDefinition({
          tools,
          terminal,
          caps,
          ...(definitionLimits ? { limits: definitionLimits } : {}),
        });
  const scripted = createScriptedPorts(script);
  const outcome = await runTurn(def, createAdmitted(admitted), scripted.ports);
  return { outcome, ...scripted };
}
const calls = (r) => [r.log.generate.length, r.log.invoke.length];
const read = (id, key = 'k') => call(id, 'read_doc', { key });

// ---- Admission ---------------------------------------------------------------------------------

test('AGT-1 AGT-46 a completed turn resolves to the closed outcome', async () => {
  const r = await run({
    generate: [
      proposals([read('c1', 'A'), read('c2', 'B')]),
      answer('A and B.'),
    ],
    invoke: [ok({ text: 'alpha' }), ok({ text: 'beta' })],
  });
  assert.deepEqual(r.outcome, {
    code: 'ok',
    answer: 'A and B.',
    notInvoked: [],
    effects: { applied: [], unresolved: [] },
    usage: { steps: 2, toolAttempts: 2, inputTokens: 20, outputTokens: 10 },
  });
  assert.deepEqual(calls(r), [2, 2]);
});

test('AGT-2 a malformed admission or definition ends with invalid-admission and calls no port', async () => {
  const bad = [
    { admitted: { limits: { maxSteps: Number.NaN } } },
    { admitted: { limits: { maxSteps: Number.POSITIVE_INFINITY } } },
    { admitted: { limits: { maxToolAttempts: -1 } } },
    { admitted: { limits: { maxCallsPerStep: 1.5 } } },
    { admitted: { limits: { maxCallsPerStep: 0 } } },
    { admitted: { limits: { deadlineAt: '100' } } },
    { admitted: { limits: { surprise: 1 } } },
    { admitted: { limits: { submissionAttempts: 1 } } }, // only for a tool terminal
    { admitted: { turnId: '' } },
    { admitted: { turnId: 7 } },
    { admitted: { userInput: '' } },
    { admitted: { userInput: undefined } },
    { definition: { ...createDefinition(), tools: [{ name: 'BAD' }] } },
    { definition: { ...createDefinition(), instructions: 3 } },
    { definition: null },
  ];
  for (const scenario of bad) {
    const r = await run(scenario);
    assert.equal(r.outcome.code, 'invalid-admission', JSON.stringify(scenario));
    assert.deepEqual(r.log.events, [], JSON.stringify(scenario));
  }
  const nullLimits = createScriptedPorts();
  assert.equal(
    (
      await runTurn(
        createDefinition(),
        { ...createAdmitted(), limits: null },
        nullLimits.ports,
      )
    ).code,
    'invalid-admission',
  );
  assert.deepEqual(nullLimits.log.events, []);
  const missing = createAdmitted();
  delete missing.limits.maxSteps;
  const scripted = createScriptedPorts();
  const outcome = await runTurn(createDefinition(), missing, scripted.ports);
  assert.equal(outcome.code, 'invalid-admission');
  assert.deepEqual(scripted.log.events, []);
});

test('AGT-3 definition ceilings lower the admitted limits, never raise them', async () => {
  // Ceiling of 2 steps: step 2 is the last allowed, so it is final.
  const lowered = await run({
    definitionLimits: { maxSteps: 2, maxToolCalls: 4 },
    generate: [proposals([read('c1')]), answer('done')],
    invoke: [ok()],
  });
  assert.equal(lowered.outcome.code, 'ok');
  assert.equal(lowered.log.generate[1].finalOnly, true);
  // A ceiling above the admitted limit does not raise it: 2 admitted steps stay 2.
  const notRaised = await run({
    definitionLimits: { maxSteps: 100, maxToolCalls: 100 },
    admitted: { limits: { maxSteps: 2 } },
    generate: [proposals([read('c1')]), answer('done')],
    invoke: [ok()],
  });
  assert.equal(notRaised.log.generate[1].finalOnly, true);
  // A ceiling of 1 tool call refuses a batch of 2.
  const fewer = await run({
    definitionLimits: { maxSteps: 4, maxToolCalls: 1 },
    generate: [proposals([read('c1'), read('c2')]), answer('done')],
  });
  assert.equal(fewer.outcome.code, 'ok');
  assert.equal(fewer.log.invoke.length, 0);
});

test('AGT-3 lowered limits that leave no usable turn are invalid-admission before any port call', async () => {
  const cases = [
    { definitionLimits: { maxSteps: 0, maxToolCalls: 4 } },
    { admitted: { limits: { finalOutputTokens: 1024 } } }, // no ordinary output allowance
    { admitted: { limits: { finalOutputTokens: 2000 } } },
    {
      tools: SUBMIT_TOOLS,
      terminal: { tool: 'submit' },
      admitted: { limits: { submissionAttempts: 3, maxSteps: 3 } },
    },
    {
      tools: SUBMIT_TOOLS,
      terminal: { tool: 'submit' },
      admitted: { limits: { submissionAttempts: 2, maxToolAttempts: 2 } },
    },
    {
      tools: SUBMIT_TOOLS,
      terminal: { tool: 'submit' },
      admitted: { limits: { submissionAttempts: 4 } },
    },
    {
      tools: SUBMIT_TOOLS,
      terminal: { tool: 'submit' },
      admitted: { limits: { submissionAttempts: 0 } },
    },
    { tools: SUBMIT_TOOLS, terminal: { tool: 'submit' } }, // submissionAttempts missing
  ];
  for (const scenario of cases) {
    const r = await run(scenario);
    assert.equal(r.outcome.code, 'invalid-admission', JSON.stringify(scenario));
    assert.deepEqual(r.log.events, [], JSON.stringify(scenario));
  }
});

test('AGT-4 an initial context over a cap ends with context-limit and calls no port', async () => {
  const r = await run({ caps: { inputBytes: 10 } });
  assert.equal(r.outcome.code, 'context-limit');
  assert.deepEqual(r.log.events, []);
});

// ---- Steps ---------------------------------------------------------------------------------------

test('AGT-5 each step makes one generation request and a failed step is never retried', async () => {
  const r = await run({
    generate: [{ kind: 'failed', code: 'provider-down' }],
  });
  assert.equal(r.outcome.code, 'generation-failed');
  assert.deepEqual(calls(r), [1, 0]);
  assert.equal(r.outcome.usage.steps, 1);
});

test('AGT-6 AGT-44 a step request carries exactly the step id, context, offered tools, phase, terminal and allowances', async () => {
  const r = await run({
    generate: [proposals([read('c1')]), answer('done')],
    invoke: [ok()],
  });
  const [first, second] = r.log.generate;
  assert.deepEqual(Object.keys(first).sort(), [
    'exposure',
    'finalOnly',
    'instructions',
    'messages',
    'remaining',
    'stepId',
    'terminal',
  ]);
  assert.equal(first.stepId, 'turn-1:s1');
  assert.equal(second.stepId, 'turn-1:s2');
  assert.equal(first.instructions, 'You are a bounded research agent.');
  assert.deepEqual(first.exposure, ['read_doc']);
  assert.equal(first.finalOnly, false);
  assert.equal(first.terminal, 'text');
  assert.deepEqual(first.remaining, {
    deadlineAt: DEADLINE,
    inputTokens: LIMITS.maxCumulativeInputTokens,
    outputTokens: LIMITS.maxCumulativeOutputTokens - LIMITS.finalOutputTokens,
  });
});

test('AGT-7 each non-answer observation and a throwing port map to their codes', async () => {
  const cases = [
    [{ kind: 'failed', code: 'x' }, 'generation-failed'],
    [{ kind: 'unknown', code: 'x' }, 'generation-unresolved'],
    [{ kind: 'refused', code: 'generation-limit' }, 'generation-limit'],
    [{ kind: 'refused', code: 'capacity-limit' }, 'capacity-limit'],
    [{ kind: 'refused', code: 'context-limit' }, 'context-limit'],
    [{ kind: 'refused', code: 'route-unavailable' }, 'generation-failed'],
    [{ kind: 'cancelled', code: 'x' }, 'cancelled'],
    [
      () => {
        throw new Error('boom');
      },
      'generation-failed',
    ],
  ];
  for (const [observation, code] of cases) {
    const r = await run({ generate: [observation] });
    assert.equal(r.outcome.code, code, JSON.stringify(observation));
    assert.deepEqual(calls(r), [1, 0]);
  }
});

// ---- Capabilities offered ------------------------------------------------------------------------

test('AGT-8 ordinary steps offer the definition tools; the final step offers none, or only the submission tool', async () => {
  const text = await run({
    tools: EDIT_TOOLS,
    generate: [
      proposals([call('c1', 'read_record')]),
      proposals([call('c2', 'read_record')]),
      proposals([call('c3', 'read_record')]),
      answer('done'),
    ],
    invoke: [ok(), ok(), ok()],
  });
  assert.deepEqual(
    text.log.generate.map((g) => [g.exposure, g.finalOnly]),
    [
      [['read_record', 'edit_record'], false],
      [['read_record', 'edit_record'], false],
      [['read_record', 'edit_record'], false],
      [[], true],
    ],
  );
  const tool = await run({
    tools: SUBMIT_TOOLS,
    terminal: { tool: 'submit' },
    admitted: { limits: { maxSteps: 2, submissionAttempts: 1 } },
    generate: [proposals([read('c1')]), proposals([call('c2', 'submit')])],
    invoke: [ok(), ok({ id: 'p1' })],
  });
  assert.deepEqual(
    tool.log.generate.map((g) => [g.exposure, g.finalOnly]),
    [
      [['read_doc', 'submit'], false],
      [['submit'], true],
    ],
  );
});

test('AGT-9 AGT-67 a call to a tool not offered in the step refuses the batch and runs nothing', async () => {
  const unknown = await run({
    generate: [proposals([read('c1'), call('c2', 'delete_all')])],
  });
  assert.equal(unknown.outcome.code, 'invalid-proposal');
  assert.deepEqual(calls(unknown), [1, 0]);
  // A read tool proposed in the final phase of a tool terminal is not offered there.
  const final = await run({
    tools: SUBMIT_TOOLS,
    terminal: { tool: 'submit' },
    admitted: { limits: { maxSteps: 2, submissionAttempts: 1 } },
    generate: [proposals([read('c1')]), proposals([read('c2')])],
    invoke: [ok()],
  });
  assert.equal(final.outcome.code, 'invalid-proposal');
  assert.deepEqual(calls(final), [2, 1]);
});

// ---- Proposal batches ----------------------------------------------------------------------------

test('AGT-10 a structurally invalid batch ends with invalid-proposal and runs no call', async () => {
  const batches = [
    [],
    [read('')],
    [read('x'.repeat(129))],
    [{ toolCallId: 'c1', toolName: 7, input: {} }],
    [read('c1'), call('c2', 'read_doc', { blob: 'x'.repeat(2000) })], // over maxToolInputBytes
    [call('c1', 'read_doc', { n: 10n })], // not JSON
  ];
  for (const batch of batches) {
    const observation = {
      kind: 'proposals',
      calls: batch,
      responseMessages: [],
      usage: USAGE,
    };
    const r = await run({ generate: [observation] });
    assert.equal(r.outcome.code, 'invalid-proposal', String(batch.length));
    assert.equal(r.log.invoke.length, 0);
    assert.equal(r.outcome.usage.toolAttempts, 0);
  }
});

test('AGT-11 a call id repeated in the batch or the task ends with duplicate-conflict and runs no call of the batch', async () => {
  const inBatch = await run({
    generate: [proposals([read('c1'), read('c1')])],
  });
  assert.equal(inBatch.outcome.code, 'duplicate-conflict');
  assert.equal(inBatch.log.invoke.length, 0);
  const inTask = await run({
    generate: [proposals([read('c1')]), proposals([read('c2'), read('c1')])],
    invoke: [ok()],
  });
  assert.equal(inTask.outcome.code, 'duplicate-conflict');
  assert.equal(inTask.log.invoke.length, 1);
});

test('AGT-12 a batch that would pass the tool-attempt limit runs nothing, names what is left and the turn goes on', async () => {
  const r = await run({
    admitted: { limits: { maxToolAttempts: 3 } },
    generate: [
      proposals([read('c1'), read('c2')]),
      proposals([read('c3'), read('c4')]),
      answer('done'),
    ],
    invoke: [ok(), ok()],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.equal(r.log.invoke.length, 2);
  assert.equal(r.outcome.usage.toolAttempts, 2);
  assert.match(
    JSON.stringify(r.log.generate[2].messages.at(-1)),
    /tool-limit.*1 more tool call.*proposed 2/,
  );
  // Under a tool terminal the reserved submission stays available.
  const reserved = await run({
    tools: SUBMIT_TOOLS,
    terminal: { tool: 'submit' },
    admitted: { limits: { maxToolAttempts: 3, submissionAttempts: 1 } },
    generate: [
      proposals([read('c1')]),
      proposals([read('c2'), read('c3')]),
      proposals([call('c4', 'submit', { text: 'p' })]),
    ],
    invoke: [ok(), ok({ proposal: 'p1' })],
  });
  assert.equal(reserved.outcome.code, 'ok');
  assert.deepEqual(reserved.outcome.submitted, { proposal: 'p1' });
  assert.equal(reserved.log.invoke.length, 2);
});

test('AGT-13 AGT-19 attempts are reserved for the whole batch and never refunded', async () => {
  const r = await run({
    tools: EDIT_TOOLS,
    generate: [
      proposals([call('c1', 'edit_record'), call('c2', 'read_record')]),
    ],
    invoke: [{ kind: 'denied', code: 'not-yours', effect: 'none' }],
  });
  assert.equal(r.outcome.code, 'effect-denied');
  assert.equal(r.outcome.usage.toolAttempts, 2);
  assert.deepEqual(r.outcome.notInvoked, ['turn-1:e1']);
});

// ---- Tool calls ----------------------------------------------------------------------------------

test('AGT-14 AGT-44 calls run serially in proposal order with ordinals and effect keys counted across the task', async () => {
  const r = await run({
    generate: [
      proposals([read('c1', 'A'), read('c2', 'B')]),
      proposals([read('c3', 'C')]),
      answer('done'),
    ],
    invoke: [ok(), ok(), ok()],
  });
  assert.deepEqual(r.log.invoke, [
    {
      ordinal: 0,
      effectKey: 'turn-1:e0',
      toolName: 'read_doc',
      toolCallId: 'c1',
      input: { key: 'A' },
    },
    {
      ordinal: 1,
      effectKey: 'turn-1:e1',
      toolName: 'read_doc',
      toolCallId: 'c2',
      input: { key: 'B' },
    },
    {
      ordinal: 2,
      effectKey: 'turn-1:e2',
      toolName: 'read_doc',
      toolCallId: 'c3',
      input: { key: 'C' },
    },
  ]);
  const order = r.log.events.filter((e) => e === 'generate' || e === 'invoke');
  assert.deepEqual(order, [
    'generate',
    'invoke',
    'invoke',
    'generate',
    'invoke',
    'generate',
  ]);
});

test('AGT-15 ok and recoverable results continue as one tool message in proposal order', async () => {
  const step = proposals([read('c1', 'A'), read('c2', 'B')]);
  const r = await run({
    generate: [step, answer('done')],
    invoke: [
      ok({ text: 'alpha' }),
      { kind: 'recoverable', code: 'not-found', detail: 'B' },
    ],
  });
  assert.equal(r.outcome.code, 'ok');
  const messages = r.log.generate[1].messages;
  assert.deepEqual(messages.slice(-2), [
    step.responseMessages[0],
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'read_doc',
          output: { type: 'json', value: { text: 'alpha' } },
        },
        {
          type: 'tool-result',
          toolCallId: 'c2',
          toolName: 'read_doc',
          output: {
            type: 'error-json',
            value: { code: 'not-found', detail: 'B' },
          },
        },
      ],
    },
  ]);
});

test('AGT-16 AGT-35 a stopping tool outcome ends the turn with its code and runs no later call', async () => {
  const cases = [
    [{ kind: 'denied', code: 'x', effect: 'none' }, 'effect-denied'],
    [{ kind: 'failed', code: 'x', effect: 'none' }, 'effect-failed'],
    [{ kind: 'cancelled', effect: 'none' }, 'cancelled'],
    [{ kind: 'unknown', recoveryRef: 'r-1' }, 'unknown-effect'],
  ];
  for (const [outcome, code] of cases) {
    const r = await run({
      generate: [proposals([read('c1'), read('c2')])],
      invoke: [outcome],
    });
    assert.equal(r.outcome.code, code);
    assert.deepEqual(calls(r), [1, 1]);
    assert.deepEqual(r.outcome.notInvoked, ['turn-1:e1']);
    assert.equal(r.outcome.answer, undefined);
  }
});

test('AGT-17 AGT-20 an ok output that is not JSON or over a result limit ends with effect-failed and keeps a write effect', async () => {
  const over = await run({
    tools: EDIT_TOOLS,
    generate: [proposals([call('c1', 'edit_record')])],
    invoke: [ok({ blob: 'x'.repeat(5000) })],
  });
  assert.equal(over.outcome.code, 'effect-failed');
  assert.deepEqual(over.outcome.effects.applied, ['turn-1:e0']);
  const cumulative = await run({
    admitted: { limits: { maxCumulativeToolResultBytes: 5000 } },
    generate: [proposals([read('c1'), read('c2')])],
    invoke: [ok({ blob: 'x'.repeat(3000) }), ok({ blob: 'x'.repeat(3000) })],
  });
  assert.equal(cumulative.outcome.code, 'effect-failed');
  const notJson = await run({
    generate: [proposals([read('c1')])],
    invoke: [ok({ n: 1n })],
  });
  assert.equal(notJson.outcome.code, 'effect-failed');
});

test('AGT-18 a throwing tool port is an unknown outcome with recover:<effectKey>', async () => {
  const r = await run({
    generate: [proposals([read('c1')])],
    invoke: [
      () => {
        throw new Error('lost');
      },
    ],
  });
  assert.equal(r.outcome.code, 'unknown-effect');
  assert.deepEqual(r.outcome.effects.unresolved, ['recover:turn-1:e0']);
});

test('AGT-19 notInvoked lists every reserved key that never reached the tool port, in order', async () => {
  const all = await run({
    generate: [proposals([read('c1'), read('c2')]), answer('done')],
    invoke: [ok(), ok()],
  });
  assert.deepEqual(all.outcome.notInvoked, []);
  const halted = await run({
    admitted: { limits: { maxCallsPerStep: 3 } },
    generate: [proposals([read('c1'), read('c2'), read('c3')])],
    invoke: [
      (_call, control) => {
        control.cancel();
        return ok();
      },
    ],
  });
  assert.equal(halted.outcome.code, 'cancelled');
  assert.deepEqual(halted.outcome.notInvoked, ['turn-1:e1', 'turn-1:e2']);
});

test('AGT-20 applied effects and unresolved references are listed', async () => {
  const r = await run({
    tools: EDIT_TOOLS,
    generate: [
      proposals([call('c1', 'read_record'), call('c2', 'edit_record')]),
      proposals([call('c3', 'edit_record')]),
    ],
    invoke: [ok(), ok(), { kind: 'unknown', recoveryRef: 'held-7' }],
  });
  assert.equal(r.outcome.code, 'unknown-effect');
  assert.deepEqual(r.outcome.effects, {
    applied: ['turn-1:e1'],
    unresolved: ['held-7'],
  });
  const appliedFailure = await run({
    generate: [proposals([read('c1')])],
    invoke: [{ kind: 'failed', code: 'x', effect: 'applied' }],
  });
  assert.deepEqual(appliedFailure.outcome.effects.applied, ['turn-1:e0']);
  const cancelledApplied = await run({
    generate: [proposals([read('c1')])],
    invoke: [{ kind: 'cancelled', effect: 'applied' }],
  });
  assert.equal(cancelledApplied.outcome.code, 'cancelled');
  assert.deepEqual(cancelledApplied.outcome.effects.applied, ['turn-1:e0']);
});

// ---- Terminals -----------------------------------------------------------------------------------

test('AGT-26 the text terminal completes on non-empty text', async () => {
  const r = await run({ generate: [answer('An early answer.')] });
  assert.equal(r.outcome.code, 'ok');
  assert.equal(r.outcome.answer, 'An early answer.');
  assert.deepEqual(calls(r), [1, 0]);
});

test('AGT-27 the object terminal completes on an object in the final step; earlier text joins the context and forces it', async () => {
  const draft = answer('Alpha is the label.');
  const r = await run({
    terminal: 'object',
    generate: [draft, objectAnswer({ label: 'Alpha' })],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(r.outcome.object, { label: 'Alpha' });
  assert.equal(r.outcome.answer, undefined);
  assert.equal(r.log.generate[1].finalOnly, true);
  assert.deepEqual(
    r.log.generate[1].messages.at(-1),
    draft.responseMessages[0],
  );
});

test('AGT-28 the tool terminal completes on an ok submission; nothing more runs', async () => {
  const r = await run({
    tools: SUBMIT_TOOLS,
    terminal: { tool: 'submit' },
    admitted: { limits: { submissionAttempts: 1 } },
    generate: [proposals([call('c1', 'submit', { text: 'p' })])],
    invoke: [ok({ proposal: 'p1' })],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(r.outcome.submitted, { proposal: 'p1' });
  assert.deepEqual(r.outcome.effects.applied, ['turn-1:e0']);
  assert.deepEqual(calls(r), [1, 1]);
  // A recoverable refusal of the submission is corrected in the same turn.
  const corrected = await run({
    tools: SUBMIT_TOOLS,
    terminal: { tool: 'submit' },
    admitted: { limits: { submissionAttempts: 1 } },
    generate: [
      proposals([call('c1', 'submit')]),
      proposals([call('c2', 'submit')]),
    ],
    invoke: [
      { kind: 'recoverable', code: 'too-short' },
      ok({ proposal: 'p2' }),
    ],
  });
  assert.equal(corrected.outcome.code, 'ok');
  // A text answer outside the final phase joins the context and makes the next step final.
  const draft = answer('Here is my passage.');
  const forced = await run({
    tools: SUBMIT_TOOLS,
    terminal: { tool: 'submit' },
    admitted: { limits: { submissionAttempts: 1 } },
    generate: [draft, proposals([call('c1', 'submit')])],
    invoke: [ok({ proposal: 'p3' })],
  });
  assert.equal(forced.outcome.code, 'ok');
  assert.deepEqual(forced.log.generate[1].exposure, ['submit']);
  assert.deepEqual(
    forced.log.generate[1].messages.at(-1),
    draft.responseMessages[0],
  );
});

const SUBMITTING = {
  tools: SUBMIT_TOOLS,
  terminal: { tool: 'submit' },
};
const oneSubmission = (generate, invoke, limits = {}) =>
  run({
    ...SUBMITTING,
    admitted: {
      limits: { submissionAttempts: 1, maxCallsPerStep: 4, ...limits },
    },
    generate,
    invoke,
  });
const outputs = (request) =>
  request.messages.at(-1).content.map((p) => p.output);

test('AGT-14 AGT-29 the other calls run first and the submission last, whatever its position', async () => {
  const r = await oneSubmission(
    [proposals([call('c1', 'submit'), read('c2'), read('c3')])],
    [ok({ text: 'a' }), ok({ text: 'b' }), ok({ proposal: 'p1' })],
  );
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(r.outcome.submitted, { proposal: 'p1' });
  assert.deepEqual(
    r.log.invoke.map((c) => [c.toolName, c.ordinal, c.effectKey]),
    [
      ['read_doc', 1, 'turn-1:e1'],
      ['read_doc', 2, 'turn-1:e2'],
      ['submit', 0, 'turn-1:e0'],
    ],
  );
  assert.deepEqual(r.outcome.notInvoked, []);
});

test('AGT-29 a failed call keeps the submission from running and is named; results stay in proposal order', async () => {
  const r = await oneSubmission(
    [
      proposals([call('c1', 'submit'), read('c2')]),
      proposals([call('c3', 'submit')]),
    ],
    [{ kind: 'recoverable', code: 'not-found' }, ok({ proposal: 'p1' })],
  );
  assert.equal(r.outcome.code, 'ok');
  assert.equal(r.log.invoke.length, 2);
  assert.deepEqual(r.outcome.notInvoked, ['turn-1:e0']);
  const [submission, other] = outputs(r.log.generate[1]);
  assert.equal(submission.value.code, 'submission-not-run');
  assert.match(submission.value.detail, /read_doc.*call 2.*not-found/);
  assert.equal(other.value.code, 'not-found');
});

test('AGT-29 two submissions in one reply are both refused in words while the other calls run', async () => {
  const r = await oneSubmission(
    [
      proposals([call('c1', 'submit'), read('c2'), call('c3', 'submit')]),
      proposals([call('c4', 'submit')]),
    ],
    [ok({ text: 'a' }), ok({ proposal: 'p1' })],
  );
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(r.outcome.notInvoked, ['turn-1:e0', 'turn-1:e2']);
  const [first, , third] = outputs(r.log.generate[1]);
  assert.equal(first.value.code, 'several-submissions');
  assert.match(third.value.detail, /one submission/);
});

test('AGT-19 AGT-29 a stopping call leaves the later calls and the submission listed in order', async () => {
  const r = await oneSubmission(
    [proposals([call('c1', 'submit'), read('c2'), read('c3')])],
    [{ kind: 'denied', code: 'x', effect: 'none' }],
  );
  assert.equal(r.outcome.code, 'effect-denied');
  assert.deepEqual(r.outcome.notInvoked, ['turn-1:e0', 'turn-1:e2']);
});

test('AGT-15 a refusal Agents itself gives says what to do', async () => {
  const codes = [
    'invalid-input',
    'input-too-large',
    'unknown-tool',
    'too-many-calls',
    'tool-limit',
    'file-not-found',
    'directory-not-found',
    'file-exists',
    'is-directory',
    'not-directory',
    'directory-not-empty',
    'read-required',
    'stale-file',
    'read-only',
    'not-applied',
    'invalid-pattern',
  ];
  for (const code of codes) {
    const r = await run({
      generate: [proposals([read('c1')]), answer('done')],
      invoke: [{ kind: 'recoverable', code }],
    });
    const [output] = outputs(r.log.generate[1]);
    assert.ok(output.value.message?.length > 20, code);
  }
});

test('AGT-30 an answer of the wrong form ends with invalid-answer; a final-step proposal with invalid-proposal', async () => {
  const cases = [
    { generate: [answer('')] },
    { generate: [answer('   ')] },
    {
      generate: [
        {
          kind: 'answer',
          text: 'a',
          object: { a: 1 },
          responseMessages: [],
          usage: USAGE,
        },
      ],
    },
    { generate: [{ kind: 'answer', responseMessages: [], usage: USAGE }] },
    { generate: [objectAnswer({ a: 1 })] }, // object under the text terminal
    { terminal: 'object', generate: [objectAnswer({ a: 1 })] }, // object outside the final step
    {
      terminal: 'object',
      admitted: { limits: { maxSteps: 1 } },
      generate: [answer('text in final step')],
    },
    {
      tools: SUBMIT_TOOLS,
      terminal: { tool: 'submit' },
      admitted: { limits: { maxSteps: 2, submissionAttempts: 1 } },
      generate: [answer('draft'), answer('text in final step')],
    },
  ];
  for (const scenario of cases) {
    const r = await run(scenario);
    assert.equal(r.outcome.code, 'invalid-answer', JSON.stringify(scenario));
    assert.equal(r.outcome.answer, undefined);
  }
  const proposal = await run({
    admitted: { limits: { maxSteps: 1 } },
    generate: [proposals([read('c1')])],
  });
  assert.equal(proposal.outcome.code, 'invalid-proposal');
  assert.equal(proposal.log.invoke.length, 0);
});

test('AGT-31 the step is final on the last step, spent attempts or the time reserve, with a finishing instruction', async () => {
  const lastStep = await run({
    admitted: { limits: { maxSteps: 1 } },
    generate: [answer('done')],
  });
  assert.equal(lastStep.log.generate[0].finalOnly, true);
  assert.notEqual(
    lastStep.log.generate[0].instructions,
    'You are a bounded research agent.',
  );
  assert.ok(
    lastStep.log.generate[0].instructions.startsWith(
      'You are a bounded research agent.',
    ),
  );
  const attempts = await run({
    admitted: { limits: { maxToolAttempts: 2 } },
    generate: [proposals([read('c1'), read('c2')]), answer('done')],
    invoke: [ok(), ok()],
  });
  assert.equal(attempts.log.generate[1].finalOnly, true);
  const reserve = await run({
    now: DEADLINE - LIMITS.finalTimeReserveMs,
    generate: [answer('done')],
  });
  assert.equal(reserve.log.generate[0].finalOnly, true);
});

test('AGT-31 AGT-33 a tool terminal has one final step per reserved submission, then ends with step-limit', async () => {
  const refused = { kind: 'recoverable', code: 'too-short' };
  const r = await run({
    tools: SUBMIT_TOOLS,
    terminal: { tool: 'submit' },
    admitted: {
      limits: { maxSteps: 4, maxToolAttempts: 3, submissionAttempts: 2 },
    },
    generate: [
      proposals([read('c1')]),
      proposals([call('c2', 'submit')]),
      proposals([call('c3', 'submit')]),
    ],
    invoke: [ok(), refused, refused],
  });
  assert.equal(r.outcome.code, 'step-limit');
  assert.deepEqual(
    r.log.generate.map((g) => g.exposure),
    [['read_doc', 'submit'], ['submit'], ['submit']],
  );
  assert.deepEqual(r.outcome.effects.applied, []);
});

// ---- Stopping ------------------------------------------------------------------------------------

test('AGT-32 cancellation is checked before each step, each call and each answer', async () => {
  const scripted = createScriptedPorts({ generate: [] });
  scripted.control.cancel();
  const first = await runTurn(
    createDefinition(),
    createAdmitted(),
    scripted.ports,
  );
  assert.equal(first.code, 'cancelled');
  assert.equal(scripted.log.generate.length, 0);

  const betweenCalls = await run({
    generate: [proposals([read('c1'), read('c2')])],
    invoke: [
      (_c, control) => {
        control.cancel();
        return ok();
      },
    ],
  });
  assert.equal(betweenCalls.outcome.code, 'cancelled');
  assert.equal(betweenCalls.log.invoke.length, 1);

  const lateAnswer = await run({
    generate: [
      (_r, control) => {
        control.cancel();
        return answer('late');
      },
    ],
  });
  assert.equal(lateAnswer.outcome.code, 'cancelled');
  assert.equal(lateAnswer.outcome.answer, undefined);
});

test('AGT-32 the deadline is checked before each step, each call and each answer', async () => {
  const past = await run({ now: DEADLINE, generate: [] });
  assert.equal(past.outcome.code, 'deadline');
  assert.equal(past.log.generate.length, 0);
  const lateAnswer = await run({
    generate: [
      (_r, control) => {
        control.setNow(DEADLINE);
        return answer('late');
      },
    ],
  });
  assert.equal(lateAnswer.outcome.code, 'deadline');
  const betweenCalls = await run({
    generate: [proposals([read('c1'), read('c2')])],
    invoke: [
      (_c, control) => {
        control.setNow(DEADLINE + 1);
        return ok();
      },
    ],
  });
  assert.equal(betweenCalls.outcome.code, 'deadline');
  assert.deepEqual(betweenCalls.outcome.notInvoked, ['turn-1:e1']);
});

test('AGT-34 the first stop is final: a fault is not replaced by a later cancellation', async () => {
  const r = await run({
    generate: [proposals([read('c1')])],
    invoke: [
      (_c, control) => {
        control.cancel();
        return { kind: 'denied', code: 'revoked', effect: 'none' };
      },
    ],
  });
  assert.equal(r.outcome.code, 'effect-denied');
});

// ---- Token accounting ----------------------------------------------------------------------------

const limits = (over) => ({ admitted: { limits: over } });

test('AGT-36 reported usage is summed and each request offers what remains', async () => {
  const r = await run({
    ...limits({
      maxCumulativeInputTokens: 10_000,
      maxCumulativeOutputTokens: 1000,
      finalOutputTokens: 100,
    }),
    generate: [
      proposals([read('c1')], { inputTokens: 1000, outputTokens: 200 }),
      answer('done', { inputTokens: 1500, outputTokens: 50 }),
    ],
    invoke: [ok()],
  });
  assert.deepEqual(r.log.generate[1].remaining, {
    deadlineAt: DEADLINE,
    inputTokens: 9000,
    outputTokens: 700,
  });
  assert.deepEqual(r.outcome.usage, {
    steps: 2,
    toolAttempts: 1,
    inputTokens: 2500,
    outputTokens: 250,
  });
});

test('AGT-36 the step is final when the input left is under twice the latest step input, or the ordinary output is spent', async () => {
  const input = await run({
    ...limits({ maxCumulativeInputTokens: 1000 }),
    generate: [
      proposals([read('c1')], { inputTokens: 400, outputTokens: 1 }),
      answer('done'),
    ],
    invoke: [ok()],
  });
  assert.equal(input.log.generate[1].finalOnly, true);
  assert.equal(input.log.generate[1].remaining.inputTokens, 600);
  const output = await run({
    ...limits({ maxCumulativeOutputTokens: 200, finalOutputTokens: 50 }),
    generate: [
      proposals([read('c1')], { inputTokens: 1, outputTokens: 150 }),
      answer('done'),
    ],
    invoke: [ok()],
  });
  assert.equal(output.log.generate[1].finalOnly, true);
  assert.equal(output.log.generate[1].remaining.outputTokens, 50);
});

test('AGT-37 an unreported count is counted as everything the step was offered', async () => {
  const noOutput = await run({
    ...limits({ maxCumulativeOutputTokens: 300, finalOutputTokens: 100 }),
    generate: [proposals([read('c1')], { inputTokens: 5 }), answer('done')],
    invoke: [ok()],
  });
  assert.equal(noOutput.log.generate[1].finalOnly, true);
  assert.equal(noOutput.log.generate[1].remaining.outputTokens, 100);
  assert.equal(noOutput.outcome.usage.outputTokens, 200 + 5);
  const noInput = await run({
    generate: [proposals([read('c1')], null)],
    invoke: [ok()],
  });
  assert.equal(noInput.outcome.code, 'generation-limit');
  assert.equal(noInput.log.generate.length, 1);
  assert.equal(
    noInput.outcome.usage.inputTokens,
    LIMITS.maxCumulativeInputTokens,
  );
});

test('AGT-38 no step is sent once the input allowance is spent or a final step would have no output', async () => {
  const input = await run({
    ...limits({ maxCumulativeInputTokens: 1000 }),
    generate: [proposals([read('c1')], { inputTokens: 1000, outputTokens: 1 })],
    invoke: [ok()],
  });
  assert.equal(input.outcome.code, 'generation-limit');
  assert.equal(input.log.generate.length, 1);
  const output = await run({
    generate: [
      proposals([read('c1')], {
        inputTokens: 1,
        outputTokens: LIMITS.maxCumulativeOutputTokens,
      }),
    ],
    invoke: [ok()],
  });
  assert.equal(output.outcome.code, 'generation-limit');
  assert.equal(output.log.generate.length, 1);
});

// ---- Invariants ----------------------------------------------------------------------------------

test('AGT-67 tool results and model text cannot add a tool, change the terminal or raise a limit', async () => {
  const r = await run({
    admitted: { limits: { maxSteps: 3 } },
    generate: [
      proposals([read('c1')]),
      proposals([read('c2')]),
      answer('done'),
    ],
    invoke: [
      ok({
        exposure: ['delete_all'],
        terminal: 'object',
        maxSteps: 100,
        tools: [{ name: 'delete_all' }],
      }),
      ok(),
    ],
  });
  assert.deepEqual(
    r.log.generate.map((g) => g.exposure),
    [['read_doc'], ['read_doc'], []],
  );
  assert.ok(r.log.generate.every((g) => g.terminal === 'text'));
  assert.equal(r.outcome.code, 'ok');
});

test('AGT-68 the same inputs and port results give the same port calls and outcome, without wall clock or randomness', async () => {
  const script = () => ({
    tools: EDIT_TOOLS,
    generate: [
      proposals([call('c1', 'read_record'), call('c2', 'edit_record')]),
      answer('done'),
    ],
    invoke: [ok(), ok()],
  });
  const realNow = Date.now;
  const realRandom = Math.random;
  Date.now = () => {
    throw new Error('wall clock read');
  };
  Math.random = () => {
    throw new Error('randomness used');
  };
  try {
    const a = await run(script());
    const b = await run(script());
    assert.deepEqual(a.outcome, b.outcome);
    assert.deepEqual(a.log, b.log);
  } finally {
    Date.now = realNow;
    Math.random = realRandom;
  }
});

test('AGT-82 a batch over the per-step limit runs nothing, names the limit and the turn goes on', async () => {
  const r = await run({
    generate: [
      proposals([read('c1'), read('c2'), read('c3')]),
      answer('Done.'),
    ],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.equal(r.log.invoke.length, 0);
  assert.equal(r.outcome.usage.toolAttempts, 0);
  assert.match(
    JSON.stringify(r.log.generate[1].messages.at(-1)),
    /too-many-calls.*at most 2 .*3/,
  );
});

test('AGT-80 AGT-82 each call of an oversized batch is told to the port', async () => {
  const told = [];
  const scripted = createScriptedPorts({
    generate: [
      proposals([read('c1'), read('c2'), read('c3')]),
      answer('Done.'),
    ],
  });
  await runTurn(createDefinition(), createAdmitted(), {
    ...scripted.ports,
    callRefused: (refused) => {
      told.push([refused.ordinal, refused.toolName, refused.code]);
    },
  });
  assert.deepEqual(
    told,
    [0, 1, 2].map((ordinal) => [ordinal, 'read_doc', 'too-many-calls']),
  );
});

test('AGT-81 a text answer under a tool terminal is reminded, within the textReminders limit', async () => {
  const r = await run({
    tools: SUBMIT_TOOLS,
    terminal: { tool: 'submit' },
    admitted: { limits: { submissionAttempts: 1, textReminders: 1 } },
    generate: [
      answer('Thinking.'),
      answer('Still thinking.'),
      proposals([call('c1', 'submit', { text: 'p' })]),
    ],
    invoke: [ok({ proposal: 'p1' })],
  });
  assert.equal(r.outcome.code, 'ok');
  const [first, second, third] = r.log.generate;
  assert.equal(first.finalOnly, false);
  assert.equal(second.finalOnly, false);
  assert.match(
    JSON.stringify(second.messages.at(-1)),
    /must call a tool.*submit/,
  );
  assert.equal(second.messages.at(-1).role, 'user');
  assert.equal(third.finalOnly, true);
});

test('AGT-80 each call refused without being invoked is told to the port, whose throw changes nothing', async () => {
  const told = [];
  const scripted = createScriptedPorts({
    generate: [
      proposals([call('c1', 'submit'), call('c2', 'submit')]),
      proposals([call('c3', 'submit')]),
    ],
    invoke: [ok({ proposal: 'p1' })],
  });
  const outcome = await runTurn(
    createDefinition({ tools: SUBMIT_TOOLS, terminal: { tool: 'submit' } }),
    createAdmitted({ limits: { submissionAttempts: 1 } }),
    {
      ...scripted.ports,
      callRefused: (refused) => {
        told.push([refused.ordinal, refused.toolName, refused.code]);
        throw new Error('consumer failure');
      },
    },
  );
  assert.equal(outcome.code, 'ok');
  assert.deepEqual(told, [
    [0, 'submit', 'several-submissions'],
    [1, 'submit', 'several-submissions'],
  ]);
});
