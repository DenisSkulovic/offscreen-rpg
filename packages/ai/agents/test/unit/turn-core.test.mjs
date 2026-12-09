import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fixtureTurnLimits,
  resolveTurnLimits,
} from '../../dist/turn/limits.js';
import {
  createOutcomeRecorder,
  TURN_CODE_STATE,
} from '../../dist/turn/outcome.js';
import { runTurn } from '../../dist/turn/run-turn.js';
import {
  DEADLINE,
  EDIT_TOOLS,
  RESEARCH_SCENARIO,
  RESEARCH_TOOLS,
  answer,
  call,
  createAdmitted,
  createDefinition,
  createScriptedPorts,
  objectAnswer,
  ok,
  proposals,
} from '../fixtures/scripted-ports.mjs';

const IDS = { taskId: 'task-1', runId: 'run-1', turnId: 'turn-1' };

async function run({
  tools = RESEARCH_TOOLS,
  terminal,
  definitionLimits,
  admitted,
  ...script
} = {}) {
  const definition = createDefinition({
    tools,
    terminal,
    ...(definitionLimits ? { limits: definitionLimits } : {}),
  });
  const scripted = createScriptedPorts(script);
  const outcome = await runTurn(
    definition,
    createAdmitted(admitted),
    scripted.ports,
  );
  return { outcome, ...scripted };
}
const counts = (r) => [r.log.generate.length, r.log.invoke.length];
const toolMessage = (request) => request.messages.at(-1);

// ---- T01: limits and outcome -------------------------------------------------------------

test('invalid, non-finite or negative limits are refused before any port call', async () => {
  const bad = [
    { maxSteps: Number.NaN },
    { maxSteps: Number.POSITIVE_INFINITY },
    { maxToolAttempts: -1 },
    { maxCallsPerStep: 1.5 },
    { deadlineAt: -1 },
    { maxSteps: 0 },
    { finalOutputTokens: 0 },
    { maxCumulativeOutputTokens: 128 },
    { maxToolResultBytes: '4096' },
    { finalTimeReserveMs: -5 },
    { maxToolInputBytes: undefined },
    { surprise: 1 },
  ];
  for (const limits of bad) {
    let nowCalls = 0;
    const scripted = createScriptedPorts({ generate: [answer('x')] });
    const ports = {
      ...scripted.ports,
      now: () => {
        nowCalls += 1;
        return 0;
      },
    };
    const outcome = await runTurn(
      createDefinition(),
      createAdmitted({ limits }),
      ports,
    );
    assert.equal(outcome.code, 'invalid-admission', JSON.stringify(limits));
    assert.equal(outcome.status, 'denied');
    assert.deepEqual(
      [scripted.log.generate.length, scripted.log.invoke.length, nowCalls],
      [0, 0, 0],
    );
    assert.equal(outcome.steps, 0);
  }
  for (const limits of [null, [], 'x'])
    assert.equal(
      resolveTurnLimits(limits, { maxSteps: 4, maxToolCalls: 4 }).ok,
      false,
    );
});

test('missing identity or an invalid execution definition is refused before any port call', async () => {
  for (const admitted of [
    { taskId: '' },
    { turnId: undefined },
    { mission: '' },
  ]) {
    const r = await run({ admitted, generate: [answer('x')] });
    assert.equal(r.outcome.code, 'invalid-admission');
    assert.deepEqual(counts(r), [0, 0]);
  }
  const valid = createDefinition({ tools: EDIT_TOOLS });
  const invalid = [
    { ...valid, tools: [...valid.tools, valid.tools[0]] },
    { ...valid, tools: [{ ...valid.tools[0], digest: 'x' }] },
    { ...valid, terminal: { tool: 'read_record_v1' } },
    { ...valid, limits: { maxSteps: 4 } },
    { ...valid, tools: undefined },
  ];
  for (const definition of invalid) {
    const scripted = createScriptedPorts({ generate: [answer('x')] });
    const outcome = await runTurn(
      definition,
      createAdmitted(),
      scripted.ports,
    );
    assert.equal(outcome.code, 'invalid-admission');
    assert.deepEqual(
      [scripted.log.generate.length, scripted.log.invoke.length],
      [0, 0],
    );
  }
});

test('valid limits are lowered to the definition ceilings and never raised', () => {
  const result = resolveTurnLimits(fixtureTurnLimits(DEADLINE), {
    maxSteps: 2,
    maxToolCalls: 9,
  });
  assert.ok(result.ok);
  assert.equal(result.limits.maxSteps, 2);
  assert.equal(result.limits.maxToolAttempts, 4);
});

test('the closed code table covers every code once and matches the record', () => {
  assert.equal(Object.keys(TURN_CODE_STATE).length, 18);
  assert.equal(TURN_CODE_STATE.ok, 'completed');
  assert.equal(TURN_CODE_STATE['duplicate-conflict'], 'denied');
  assert.equal(TURN_CODE_STATE.deadline, 'limit-reached');
  assert.equal(TURN_CODE_STATE['cleanup-unconfirmed'], 'failed');
  assert.equal(TURN_CODE_STATE.cancelled, 'cancelled');
});

test('outcome: first sticky stop wins and later text cannot overwrite a fault', () => {
  const recorder = createOutcomeRecorder(IDS);
  recorder.stop('effect-failed');
  recorder.stop('cancelled');
  const outcome = recorder.finish({ answer: 'late text' });
  assert.equal(outcome.code, 'effect-failed');
  assert.equal(outcome.status, 'failed');
  assert.equal(outcome.answer, undefined);
});

test('outcome: completed requires no unresolved effect and positive cleanup', () => {
  const clean = createOutcomeRecorder(IDS);
  assert.equal(clean.finish({ answer: 'done' }).code, 'ok');

  const unresolved = createOutcomeRecorder(IDS);
  unresolved.unresolvedEffect('ref-1');
  const a = unresolved.finish({ answer: 'done' });
  assert.deepEqual(
    [a.status, a.code, a.cleanup, a.answer],
    ['failed', 'unknown-effect', 'quarantined', undefined],
  );
  assert.deepEqual(a.effects.unresolvedEffectRefs, ['ref-1']);

  const quarantined = createOutcomeRecorder(IDS);
  quarantined.quarantine();
  assert.equal(
    quarantined.finish({ answer: 'done' }).code,
    'cleanup-unconfirmed',
  );

  assert.equal(createOutcomeRecorder(IDS).finish().code, 'step-limit');
});

// ---- T02: basic routes --------------------------------------------------------------------

test('fixed research scenario: exact outcome object and exact port-call counts', async () => {
  const r = await run({
    tools: RESEARCH_SCENARIO.tools,
    generate: [...RESEARCH_SCENARIO.generate],
    invoke: [...RESEARCH_SCENARIO.invoke],
  });
  assert.deepEqual(r.outcome, RESEARCH_SCENARIO.expectedOutcome);
  assert.deepEqual(counts(r), [
    RESEARCH_SCENARIO.expectedCalls.generate,
    RESEARCH_SCENARIO.expectedCalls.invoke,
  ]);
  assert.deepEqual(r.log.events, ['generate', 'invoke', 'invoke', 'generate']);
  assert.deepEqual(
    r.log.invoke.map((c) => [c.ordinal, c.effectKey, c.toolCallId]),
    [
      [0, 'turn-1:e0', 'c1'],
      [1, 'turn-1:e1', 'c2'],
    ],
  );
  const [first, second] = r.log.generate;
  assert.deepEqual(first.exposure, ['read_doc_v1']);
  assert.equal(first.finalOnly, false);
  assert.equal(first.stepId, 'turn-1:s1');
  assert.equal(second.stepId, 'turn-1:s2');
  assert.equal(second.messages.at(-1).role, 'tool');
  assert.deepEqual(
    second.messages.at(-1).content.map((p) => p.toolCallId),
    ['c1', 'c2'],
  );
});

test('editing: read, edit, answer yields one effect id', async () => {
  const r = await run({
    tools: EDIT_TOOLS,
    generate: [
      proposals(call('c1', 'read_record_v1')),
      proposals(call('c2', 'edit_record_v1', { expected: 'r1' })),
      answer('Edited.'),
    ],
    invoke: [ok({ rev: 'r1' }), ok({ rev: 'r2' })],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(r.outcome.effects, {
    knownEffectIds: ['turn-1:e1'],
    unresolvedEffectRefs: [],
  });
  assert.deepEqual([r.outcome.steps, r.outcome.toolAttempts], [3, 2]);
  assert.deepEqual(counts(r), [3, 2]);
});

test('stale recovery: recoverable stale-revision, re-read, edit at r2 commits once', async () => {
  const r = await run({
    tools: EDIT_TOOLS,
    generate: [
      proposals(call('c1', 'read_record_v1')),
      proposals(call('c2', 'edit_record_v1', { expected: 'r1' })),
      proposals(
        call('c3', 'read_record_v1'),
        call('c4', 'edit_record_v1', { expected: 'r2' }),
      ),
      answer('Edited at r2.'),
    ],
    invoke: [
      ok({ rev: 'r1' }),
      { kind: 'recoverable', code: 'stale-revision', detail: 'current r2' },
      ok({ rev: 'r2' }),
      ok({ rev: 'r3' }),
    ],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(counts(r), [4, 4]);
  assert.deepEqual(r.outcome.effects.knownEffectIds, ['turn-1:e3']);
  const afterStale = toolMessage(r.log.generate[2]);
  assert.equal(afterStale.role, 'tool');
  assert.deepEqual(afterStale.content[0].output, {
    type: 'error-json',
    value: { code: 'stale-revision', detail: 'current r2' },
  });
});

test('an early answer completes in one step with no tool call', async () => {
  const r = await run({ generate: [answer('Done early.')] });
  assert.deepEqual(r.outcome, {
    ...IDS,
    status: 'completed',
    code: 'ok',
    answer: 'Done early.',
    steps: 1,
    toolAttempts: 0,
    notInvoked: [],
    effects: { knownEffectIds: [], unresolvedEffectRefs: [] },
    cleanup: 'settled',
  });
  assert.deepEqual(counts(r), [1, 0]);
});

// ---- T02: batch and attempt rules ---------------------------------------------------------

test('three proposals in one step (fixture maximum 2) refuse the whole batch with zero invocations', async () => {
  const r = await run({
    generate: [
      proposals(
        call('a', 'read_doc_v1'),
        call('b', 'read_doc_v1'),
        call('c', 'read_doc_v1'),
      ),
      answer('x'),
    ],
  });
  assert.deepEqual(
    [r.outcome.status, r.outcome.code],
    ['denied', 'invalid-proposal'],
  );
  assert.deepEqual(counts(r), [1, 0]);
});

test('skill and skill_read calls batch like any read tool', async () => {
  const tools = [...RESEARCH_TOOLS, ['skill', 'read'], ['skill_read', 'read']];
  const r = await run({
    tools,
    generate: [
      proposals(
        call('a', 'skill', { name: 's' }),
        call('b', 'skill_read', { skillName: 's', path: 'p' }),
      ),
      answer('x'),
    ],
    invoke: [ok({ loaded: 's' }), ok({ text: 't' })],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(counts(r), [2, 2]);
  assert.equal(r.outcome.toolAttempts, 2);
});

test('duplicate and unknown names and oversized input refuse the whole batch with zero calls', async () => {
  const tools = RESEARCH_TOOLS;
  const cases = [
    [
      'duplicate-conflict',
      [call('a', 'read_doc_v1'), call('a', 'read_doc_v1')],
    ],
    ['invalid-proposal', [call('a', 'read_doc_v1'), call('b', 'nope_v1')]],
    [
      'invalid-proposal',
      [call('a', 'select_tool_group_v1', { groupId: 'g1' })],
    ],
    [
      'invalid-proposal',
      [call('a', 'read_doc_v1', { blob: 'x'.repeat(2000) })],
    ],
  ];
  for (const [code, batch] of cases) {
    const r = await run({
      tools,
      generate: [proposals(...batch), answer('x')],
    });
    assert.deepEqual([r.outcome.code, ...counts(r)], [code, 1, 0], code);
    assert.equal(r.outcome.toolAttempts, 0);
  }
  const reused = await run({
    generate: [
      proposals(call('a', 'read_doc_v1')),
      proposals(call('a', 'read_doc_v1')),
      answer('x'),
    ],
    invoke: [ok()],
  });
  assert.deepEqual(
    [reused.outcome.code, ...counts(reused)],
    ['duplicate-conflict', 2, 1],
  );
});

test('attempts reserved for the whole batch are not refunded after a denied sibling', async () => {
  const r = await run({
    generate: [
      proposals(call('a', 'read_doc_v1'), call('b', 'read_doc_v1')),
      answer('x'),
    ],
    invoke: [{ kind: 'denied', code: 'revoked', effect: 'none' }, ok()],
  });
  assert.deepEqual(
    [r.outcome.status, r.outcome.code],
    ['denied', 'effect-denied'],
  );
  assert.deepEqual(counts(r), [1, 1]);
  assert.equal(r.outcome.toolAttempts, 2);
  assert.deepEqual(r.outcome.effects.knownEffectIds, []);
});

test('a batch that would exceed the attempt budget is refused whole as tool-limit', async () => {
  const r = await run({
    admitted: { limits: { maxToolAttempts: 3 } },
    generate: [
      proposals(call('a', 'read_doc_v1'), call('b', 'read_doc_v1')),
      proposals(call('c', 'read_doc_v1'), call('d', 'read_doc_v1')),
    ],
    invoke: [ok(), ok()],
  });
  assert.deepEqual(
    [r.outcome.status, r.outcome.code, r.outcome.toolAttempts],
    ['limit-reached', 'tool-limit', 2],
  );
  assert.deepEqual(counts(r), [2, 2]);
});

test('an oversized tool result stops the turn and keeps a write effect known', async () => {
  const r = await run({
    tools: EDIT_TOOLS,
    generate: [proposals(call('a', 'edit_record_v1')), answer('x')],
    invoke: [ok({ big: 'y'.repeat(5000) })],
  });
  assert.deepEqual(
    [r.outcome.code, r.outcome.effects.knownEffectIds],
    ['effect-failed', ['turn-1:e0']],
  );
  assert.deepEqual(counts(r), [1, 1]);
});

// ---- T02: soft wrap-up, structured terminal -----------------------------------------------

test('soft wrap-up: the last step is final-only with no tools offered', async () => {
  const r = await run({
    admitted: { limits: { maxSteps: 3 } },
    generate: [
      proposals(call('a', 'read_doc_v1')),
      proposals(call('b', 'read_doc_v1')),
      answer('Partial: B unread.'),
    ],
    invoke: [ok(), ok()],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(
    r.log.generate.map((q) => [q.finalOnly, q.exposure.length]),
    [
      [false, 1],
      [false, 1],
      [true, 0],
    ],
  );
  assert.match(r.log.generate[2].instructions, /Do not call tools/);
  assert.equal(r.log.generate[0].remaining.outputTokens, 1024 - 128);
  assert.equal(r.log.generate[2].remaining.outputTokens, 128);
});

test('attempt exhaustion and the time reserve each force the final-only step', async () => {
  const exhausted = await run({
    admitted: { limits: { maxToolAttempts: 1 } },
    generate: [proposals(call('a', 'read_doc_v1')), answer('Enough.')],
    invoke: [ok()],
  });
  assert.deepEqual(
    exhausted.log.generate.map((q) => q.finalOnly),
    [false, true],
  );

  const late = await run({ now: DEADLINE - 500, generate: [answer('Quick.')] });
  assert.equal(late.log.generate[0].finalOnly, true);
  assert.deepEqual(late.log.generate[0].exposure, []);
  assert.equal(late.outcome.code, 'ok');
});

test('terminal object: a text stop consumes the reserved final-only step which yields the object', async () => {
  const r = await run({
    terminal: 'object',
    generate: [answer('I am done.'), objectAnswer({ verdict: 'yes' })],
  });
  assert.deepEqual(r.outcome.object, { verdict: 'yes' });
  assert.equal(r.outcome.answer, undefined);
  assert.deepEqual([r.outcome.code, r.outcome.steps], ['ok', 2]);
  assert.deepEqual(
    r.log.generate.map((q) => [q.finalOnly, q.terminal, q.exposure.length]),
    [
      [false, 'object', 1],
      [true, 'object', 0],
    ],
  );
});

test('terminal mismatches are invalid-answer, never completed', async () => {
  const finalText = await run({
    terminal: 'object',
    generate: [answer('text'), answer('still text')],
  });
  assert.deepEqual(
    [finalText.outcome.code, finalText.outcome.answer],
    ['invalid-answer', undefined],
  );
  assert.equal(finalText.log.generate.length, 2);
  const earlyObject = await run({
    terminal: 'object',
    generate: [objectAnswer({ a: 1 })],
  });
  assert.equal(earlyObject.outcome.code, 'invalid-answer');
  const textWithObject = await run({
    generate: [
      { kind: 'answer', text: 'x', object: { a: 1 }, responseMessages: [] },
    ],
  });
  assert.equal(textWithObject.outcome.code, 'invalid-answer');
  const empty = await run({ generate: [answer('   ')] });
  assert.equal(empty.outcome.code, 'invalid-answer');
});

test('a final-only proposal is refused with zero invocations', async () => {
  const r = await run({
    admitted: { limits: { maxSteps: 2 } },
    generate: [
      proposals(call('a', 'read_doc_v1')),
      proposals(call('b', 'read_doc_v1')),
    ],
    invoke: [ok()],
  });
  assert.deepEqual(
    [r.outcome.status, r.outcome.code],
    ['denied', 'invalid-proposal'],
  );
  assert.deepEqual(counts(r), [2, 1]);
});

test('hard exhaustion by deadline sends no further generateStep', async () => {
  const r = await run({
    generate: [proposals(call('a', 'read_doc_v1')), answer('x')],
    invoke: [
      (_c, control) => {
        control.setNow(DEADLINE);
        return ok();
      },
    ],
  });
  assert.deepEqual(
    [r.outcome.status, r.outcome.code],
    ['limit-reached', 'deadline'],
  );
  assert.deepEqual(counts(r), [1, 1]);
});

test('definition ceilings lower the step bound: maxSteps 2 makes step 2 final-only', async () => {
  const r = await run({
    definitionLimits: { maxSteps: 2, maxToolCalls: 4 },
    generate: [proposals(call('a', 'read_doc_v1')), answer('ok')],
    invoke: [ok()],
  });
  assert.deepEqual(
    r.log.generate.map((q) => q.finalOnly),
    [false, true],
  );
});

// ---- T02: sticky stops -------------------------------------------------------------------

test('unknown tool outcome stops with the recovery reference retained and no further generation', async () => {
  const r = await run({
    tools: EDIT_TOOLS,
    generate: [
      proposals(call('a', 'edit_record_v1'), call('b', 'read_record_v1')),
      answer('x'),
    ],
    invoke: [{ kind: 'unknown', recoveryRef: 'recover-77' }, ok()],
  });
  assert.deepEqual(
    [r.outcome.status, r.outcome.code, r.outcome.cleanup],
    ['failed', 'unknown-effect', 'quarantined'],
  );
  assert.deepEqual(r.outcome.effects, {
    knownEffectIds: [],
    unresolvedEffectRefs: ['recover-77'],
  });
  assert.deepEqual(counts(r), [1, 1]);
});

test('denied stops; failed with an applied effect keeps the effect known', async () => {
  const denied = await run({
    generate: [proposals(call('a', 'read_doc_v1')), answer('x')],
    invoke: [{ kind: 'denied', code: 'scope', effect: 'none' }],
  });
  assert.deepEqual(
    [denied.outcome.status, denied.outcome.code],
    ['denied', 'effect-denied'],
  );
  assert.deepEqual(counts(denied), [1, 1]);
  const failed = await run({
    tools: EDIT_TOOLS,
    generate: [proposals(call('a', 'edit_record_v1')), answer('x')],
    invoke: [{ kind: 'failed', code: 'projection', effect: 'applied' }],
  });
  assert.deepEqual(
    [
      failed.outcome.status,
      failed.outcome.code,
      failed.outcome.effects.knownEffectIds,
    ],
    ['failed', 'effect-failed', ['turn-1:e0']],
  );
  assert.deepEqual(counts(failed), [1, 1]);
});

// ---- T02: cancellation (record §2.4) -----------------------------------------------------

test('isCancelled before step 2 makes no further calls and yields cancelled', async () => {
  const r = await run({
    generate: [proposals(call('a', 'read_doc_v1')), answer('x')],
    invoke: [
      (_c, control) => {
        control.cancel();
        return ok();
      },
    ],
  });
  assert.deepEqual(
    [r.outcome.status, r.outcome.code],
    ['cancelled', 'cancelled'],
  );
  assert.deepEqual(counts(r), [1, 1]);
});

test('cancellation before the first step sends nothing', async () => {
  const r = await run({ generate: [answer('x')], cancelWhen: () => true });
  assert.deepEqual(
    [r.outcome.code, ...counts(r), r.outcome.steps],
    ['cancelled', 0, 0, 0],
  );
});

test('cancellation between batch calls starts no later call and keeps the reservation', async () => {
  const r = await run({
    generate: [
      proposals(call('a', 'read_doc_v1'), call('b', 'read_doc_v1')),
      answer('x'),
    ],
    invoke: [
      (_c, control) => {
        control.cancel();
        return ok();
      },
      ok(),
    ],
  });
  assert.deepEqual(
    [r.outcome.code, r.outcome.toolAttempts, ...counts(r)],
    ['cancelled', 2, 1, 1],
  );
});

test('a cancelled tool result with an applied effect is cancelled and keeps the effect', async () => {
  const r = await run({
    tools: EDIT_TOOLS,
    generate: [proposals(call('a', 'edit_record_v1')), answer('x')],
    invoke: [{ kind: 'cancelled', effect: 'applied' }],
  });
  assert.deepEqual(
    [r.outcome.status, r.outcome.code],
    ['cancelled', 'cancelled'],
  );
  assert.deepEqual(r.outcome.effects.knownEffectIds, ['turn-1:e0']);
  assert.deepEqual(counts(r), [1, 1]);
});

test('cancellation observed before a late answer wins over the answer', async () => {
  const r = await run({
    generate: [
      (_q, control) => {
        control.cancel();
        return answer('too late');
      },
    ],
  });
  assert.deepEqual(
    [r.outcome.status, r.outcome.code, r.outcome.answer],
    ['cancelled', 'cancelled', undefined],
  );
});

test('an interrupted generation maps to cancelled; an earlier sticky fault is kept over later cancellation', async () => {
  const interrupted = await run({
    generate: [{ kind: 'cancelled', code: 'aborted' }],
  });
  assert.equal(interrupted.outcome.code, 'cancelled');
  const faultFirst = await run({
    generate: [
      (_q, control) => {
        control.cancel();
        return { kind: 'failed', code: 'boom' };
      },
    ],
  });
  assert.equal(faultFirst.outcome.code, 'generation-failed');
});

// ---- T02: ports and limits ---------------------------------------------------------------

test('unexpected port throws map to failed (generation) and unknown (tool)', async () => {
  const gen = await run({
    generate: [
      () => {
        throw new Error('socket');
      },
    ],
  });
  assert.deepEqual(
    [gen.outcome.status, gen.outcome.code],
    ['failed', 'generation-failed'],
  );
  const tool = await run({
    generate: [proposals(call('a', 'read_doc_v1')), answer('x')],
    invoke: [
      () => {
        throw new Error('lost');
      },
    ],
  });
  assert.deepEqual(
    [tool.outcome.status, tool.outcome.code, tool.outcome.cleanup],
    ['failed', 'unknown-effect', 'quarantined'],
  );
  assert.deepEqual(tool.outcome.effects.unresolvedEffectRefs, [
    'recover:turn-1:e0',
  ]);
  assert.deepEqual(counts(tool), [1, 1]);
});

test('non-answer observations map to the closed codes', async () => {
  const cases = [
    [{ kind: 'failed', code: 'x' }, 'failed', 'generation-failed'],
    [{ kind: 'unknown', code: 'x' }, 'failed', 'generation-unresolved'],
    [{ kind: 'refused', code: 'x' }, 'failed', 'generation-failed'],
    [
      { kind: 'refused', code: 'generation-limit' },
      'limit-reached',
      'generation-limit',
    ],
    [
      { kind: 'refused', code: 'context-limit' },
      'limit-reached',
      'context-limit',
    ],
  ];
  for (const [observation, status, code] of cases) {
    const r = await run({ generate: [observation, answer('x')] });
    assert.deepEqual(
      [r.outcome.status, r.outcome.code, ...counts(r)],
      [status, code, 1, 0],
    );
  }
});

test('now past the deadline sends nothing; an answer arriving after the deadline is not completed', async () => {
  const expired = await run({ now: DEADLINE, generate: [answer('x')] });
  assert.deepEqual(
    [expired.outcome.status, expired.outcome.code, ...counts(expired)],
    ['limit-reached', 'deadline', 0, 0],
  );
  const late = await run({
    generate: [
      (_q, control) => {
        control.setNow(DEADLINE + 1);
        return answer('late');
      },
    ],
  });
  assert.deepEqual(
    [late.outcome.code, late.outcome.answer, late.outcome.steps],
    ['deadline', undefined, 1],
  );
});

test('exposure is the authorized tool set on every non-final step and empty on the final step', async () => {
  const tools = [...RESEARCH_TOOLS, ['other_v1', 'read']];
  const r = await run({
    tools,
    generate: [proposals(call('a', 'other_v1')), answer('done')],
    invoke: [ok({ r: 1 })],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(
    r.log.generate.map((q) => q.exposure),
    [
      ['read_doc_v1', 'other_v1'],
      ['read_doc_v1', 'other_v1'],
    ],
  );
  assert.deepEqual(
    r.log.invoke.map((c) => c.toolName),
    ['other_v1'],
  );
});

// ---- OD-3: terminal submission tool -------------------------------------------------------

const SUBMIT = 'edit_record_v1';
const submitRun = ({ attempts = 2, limits, ...rest } = {}) =>
  run({
    tools: EDIT_TOOLS,
    terminal: { tool: SUBMIT },
    admitted: { limits: { submissionAttempts: attempts, ...limits } },
    ...rest,
  });
const refused = { kind: 'recoverable', code: 'invalid-field' };
const exposures = (r) => r.log.generate.map((q) => q.exposure);

test('submission accepted in the ordinary phase finishes at once with no further generation', async () => {
  const r = await submitRun({
    generate: [proposals(call('a', SUBMIT))],
    invoke: [ok({ sealed: 'ref-1' })],
  });
  assert.deepEqual(
    [r.outcome.status, r.outcome.code, r.outcome.submitted],
    ['completed', 'ok', { sealed: 'ref-1' }],
  );
  assert.deepEqual(counts(r), [1, 1]);
  assert.deepEqual(r.outcome.effects.knownEffectIds, ['turn-1:e0']);
  assert.equal(r.outcome.answer, undefined);
});

test('a refused submission is corrected inside the same turn (ordinary phase)', async () => {
  const r = await submitRun({
    generate: [proposals(call('a', SUBMIT)), proposals(call('b', SUBMIT))],
    invoke: [refused, ok({ sealed: 'ref-2' })],
  });
  assert.deepEqual(
    [r.outcome.code, r.outcome.submitted],
    ['ok', { sealed: 'ref-2' }],
  );
  assert.deepEqual(counts(r), [2, 2]);
  assert.equal(
    toolMessage(r.log.generate[1]).content[0].output.type,
    'error-json',
  );
});

test('exhausted ordinary attempts enter a final phase that exposes only the submission tool', async () => {
  const r = await submitRun({
    generate: [
      proposals(call('a', 'read_record_v1')),
      proposals(call('b', 'read_record_v1')),
      proposals(call('c', SUBMIT)),
    ],
    invoke: [ok(), ok(), ok({ sealed: 'ref-3' })],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(exposures(r), [
    ['read_record_v1', SUBMIT],
    ['read_record_v1', SUBMIT],
    [SUBMIT],
  ]);
  assert.deepEqual(
    r.log.generate.map((q) => q.finalOnly),
    [false, false, true],
  );
  assert.equal(r.log.generate[2].terminal.tool, SUBMIT);
  assert.match(r.log.generate[2].instructions, /calling edit_record_v1/);
  assert.equal(r.outcome.toolAttempts, 3);
});

test('final phase: refused, then corrected on the second reserved step', async () => {
  const r = await submitRun({
    generate: [
      answer('prose'),
      proposals(call('a', SUBMIT)),
      proposals(call('b', SUBMIT)),
    ],
    invoke: [refused, ok({ sealed: 'ref-4' })],
  });
  assert.deepEqual(
    [r.outcome.code, r.outcome.submitted, r.outcome.steps],
    ['ok', { sealed: 'ref-4' }, 3],
  );
  assert.deepEqual(exposures(r), [
    ['read_record_v1', SUBMIT],
    [SUBMIT],
    [SUBMIT],
  ]);
});

test('final phase refused on every reserved step ends as step-limit with nothing applied', async () => {
  const r = await submitRun({
    generate: [
      answer('prose'),
      proposals(call('a', SUBMIT)),
      proposals(call('b', SUBMIT)),
    ],
    invoke: [refused, refused],
  });
  assert.deepEqual(
    [r.outcome.status, r.outcome.code, r.outcome.submitted],
    ['limit-reached', 'step-limit', undefined],
  );
  assert.deepEqual(counts(r), [3, 2]);
  assert.deepEqual(r.outcome.effects.knownEffectIds, []);
});

test('a text answer in the final phase is invalid-answer, not completion', async () => {
  const r = await submitRun({
    generate: [answer('prose'), answer('more prose')],
  });
  assert.deepEqual(
    [r.outcome.code, r.outcome.submitted],
    ['invalid-answer', undefined],
  );
});

test('a mixed batch is refused whole: every call gets submission-not-alone and nothing executes', async () => {
  const r = await submitRun({
    generate: [
      proposals(call('a', 'read_record_v1'), call('b', SUBMIT)),
      proposals(call('c', SUBMIT)),
    ],
    invoke: [ok({ sealed: 'ref-5' })],
  });
  assert.deepEqual(
    [r.outcome.code, r.outcome.submitted],
    ['ok', { sealed: 'ref-5' }],
  );
  assert.deepEqual(
    r.log.invoke.map((c) => c.toolName),
    [SUBMIT],
  );
  const results = toolMessage(r.log.generate[1]).content;
  assert.deepEqual(
    results.map((part) => part.toolCallId),
    ['a', 'b'],
  );
  for (const part of results) {
    assert.equal(part.output.type, 'error-json');
    assert.equal(part.output.value.code, 'submission-not-alone');
  }
  assert.equal(r.outcome.toolAttempts, 3);
  assert.deepEqual(r.outcome.notInvoked, ['turn-1:e0', 'turn-1:e1']);
});

test('an unknown submission outcome holds with its recovery reference and generates nothing more', async () => {
  const r = await submitRun({
    generate: [proposals(call('a', SUBMIT)), answer('x')],
    invoke: [{ kind: 'unknown', recoveryRef: 'recover:seal-1' }],
  });
  assert.deepEqual(
    [r.outcome.code, r.outcome.submitted],
    ['unknown-effect', undefined],
  );
  assert.deepEqual(r.outcome.effects.unresolvedEffectRefs, ['recover:seal-1']);
  assert.deepEqual(counts(r), [1, 1]);
});

test('a tool call outside the step exposure is refused whole, including a read tool in the final phase', async () => {
  const r = await submitRun({
    generate: [answer('prose'), proposals(call('a', 'read_record_v1'))],
  });
  assert.deepEqual([r.outcome.code, ...counts(r)], ['invalid-proposal', 2, 0]);
});

test('tool terminal admission bounds', async () => {
  const ceiling = { maxSteps: 4, maxToolCalls: 4 };
  const tool = { tool: SUBMIT };
  const limits = (extra) => ({ ...fixtureTurnLimits(DEADLINE), ...extra });
  assert.equal(
    resolveTurnLimits(limits({ submissionAttempts: 2 }), ceiling, tool).ok,
    true,
  );
  for (const bad of [
    {},
    { submissionAttempts: 0 },
    { submissionAttempts: 4 },
    { submissionAttempts: 1.5 },
    { submissionAttempts: 4, maxToolAttempts: 4 },
    { submissionAttempts: 3, maxSteps: 3 },
    { submissionAttempts: 2, maxToolAttempts: 2 },
  ]) {
    assert.equal(
      resolveTurnLimits(limits(bad), ceiling, tool).ok,
      false,
      JSON.stringify(bad),
    );
  }
  assert.equal(
    resolveTurnLimits(
      limits({ submissionAttempts: 1, maxToolAttempts: 2, maxSteps: 2 }),
      ceiling,
      tool,
    ).ok,
    true,
  );
  // The definition ceilings lower the bounds before the check.
  assert.equal(
    resolveTurnLimits(
      limits({ submissionAttempts: 2 }),
      { maxSteps: 2, maxToolCalls: 4 },
      tool,
    ).ok,
    false,
  );
  // text and object terminals refuse the key.
  for (const terminal of ['text', 'object']) {
    assert.equal(
      resolveTurnLimits(limits({ submissionAttempts: 2 }), ceiling, terminal)
        .ok,
      false,
    );
  }
});

// ---- W6-05 T01: reserved ordinals that never reached invokeTool ---------------------------

const WIDE = {
  admitted: { limits: { maxCallsPerStep: 3, maxToolAttempts: 4 } },
};
const three = () =>
  proposals(
    call('a', 'read_doc_v1'),
    call('b', 'read_doc_v1'),
    call('c', 'read_doc_v1'),
  );

test('notInvoked: an all-invoked batch and an answer-only turn give []', async () => {
  const r = await run({
    ...WIDE,
    generate: [three(), answer('x')],
    invoke: [ok(), ok(), ok()],
  });
  assert.deepEqual(
    [r.outcome.code, r.outcome.toolAttempts, r.outcome.notInvoked],
    ['ok', 3, []],
  );
  const early = await run({ generate: [answer('x')] });
  assert.deepEqual(early.outcome.notInvoked, []);
});

test('notInvoked: a mixed batch of three records every reserved key in order', async () => {
  const r = await run({
    tools: EDIT_TOOLS,
    terminal: { tool: SUBMIT },
    admitted: { limits: { submissionAttempts: 1, maxCallsPerStep: 3 } },
    generate: [
      proposals(
        call('a', 'read_record_v1'),
        call('b', SUBMIT),
        call('c', 'read_record_v1'),
      ),
      proposals(call('d', SUBMIT)),
    ],
    invoke: [ok({ sealed: 'ref-9' })],
  });
  assert.deepEqual(r.outcome.notInvoked, [
    'turn-1:e0',
    'turn-1:e1',
    'turn-1:e2',
  ]);
  assert.deepEqual(
    r.log.invoke.map((c) => c.effectKey),
    ['turn-1:e3'],
  );
});

test('notInvoked: a halt before call 2 of 3 records keys 1 and 2', async () => {
  const r = await run({
    ...WIDE,
    generate: [three(), answer('x')],
    invoke: [
      (_c, control) => {
        control.cancel();
        return ok();
      },
      ok(),
      ok(),
    ],
  });
  assert.deepEqual(
    [r.outcome.code, r.outcome.toolAttempts, ...counts(r)],
    ['cancelled', 3, 1, 1],
  );
  assert.deepEqual(r.outcome.notInvoked, ['turn-1:e1', 'turn-1:e2']);
});

test('notInvoked: a fault on call 1 of 3 records keys 2 and 3 but not the faulted call', async () => {
  const r = await run({
    ...WIDE,
    generate: [three(), answer('x')],
    invoke: [{ kind: 'denied', code: 'revoked', effect: 'none' }, ok(), ok()],
  });
  assert.deepEqual([r.outcome.code, ...counts(r)], ['effect-denied', 1, 1]);
  assert.deepEqual(r.outcome.notInvoked, ['turn-1:e1', 'turn-1:e2']);
});
