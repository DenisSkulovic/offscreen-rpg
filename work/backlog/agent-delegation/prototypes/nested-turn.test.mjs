// Design specimen only. Uses the existing real turn core and its scripted ports.
// Run from the repository root after building @offscreen/agents. No SDK/provider, DB or Temporal.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runTurn } from '../../../../../packages/ai/agents/dist/turn/run-turn.js';
import {
  answer,
  call,
  createAdmitted,
  createDefinition,
  createScriptedPorts,
  objectAnswer,
  ok,
  proposals,
} from '../../../../../packages/ai/agents/test/fixtures/scripted-ports.mjs';

const READ = 'read_doc_v1';
const RESEARCH = 'research_v1';
const EDIT = 'edit_record_v1';
const PARENT_PRIVATE = 'parent-only-private-draft';
const DISTRACTOR = 'child-only-irrelevant-manuscript';
const EVIDENCE = {
  view: 'adopted-a',
  collectionId: 'a',
  edition: 3,
  documentId: 'lighthouse',
  versionId: 'v7',
  start: 0,
  end: 17,
};
const REPORT = {
  completeness: 'answered',
  findings: [{ claim: 'The lamp is blue.', evidence: [EVIDENCE] }],
  uncertainties: [],
};
const REQUEST = { objective: 'What color is the lamp?' };
const refKeys = Object.keys(EVIDENCE).sort().join(',');
const bytes = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8');
const keys = (value, expected) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join(',') === expected;

// Deliberately tiny fixture, not a proposed RET schema or production validator. Check exact
// reference against actual fixture read, not only against the requested view. No hidden text.
function validReport(value, readEvidence) {
  if (
    !keys(value, 'completeness,findings,uncertainties') ||
    bytes(value) > 1024
  )
    return false;
  if (
    value.completeness !== 'answered' ||
    !Array.isArray(value.findings) ||
    value.findings.length !== 1 ||
    !Array.isArray(value.uncertainties) ||
    value.uncertainties.length !== 0
  )
    return false;
  const finding = value.findings[0];
  return (
    keys(finding, 'claim,evidence') &&
    typeof finding.claim === 'string' &&
    finding.claim.length > 0 &&
    finding.claim.length <= 160 &&
    Array.isArray(finding.evidence) &&
    finding.evidence.length === 1 &&
    keys(finding.evidence[0], refKeys) &&
    readEvidence &&
    refKeys
      .split(',')
      .every((key) => finding.evidence[0][key] === EVIDENCE[key])
  );
}

const childDefinition = createDefinition({
  tools: [[READ, 'read']],
  terminal: 'object',
  limits: { maxSteps: 3, maxToolCalls: 2 },
});
const parentDefinition = createDefinition({
  tools: [
    [RESEARCH, 'write'],
    [READ, 'read'],
  ],
  limits: { maxSteps: 2, maxToolCalls: 2 },
});

// Fake host accounting: a fixed shared step allotment, parent reserve, one child, one
// known test disposition. No claim about actual token metering, durable replay or money.
async function delegated({
  scenario = 'success',
  totalSteps = 5,
  report = REPORT,
} = {}) {
  const record = {
    childStarts: 0,
    child: undefined,
    reads: [],
    order: [],
    used: 0,
    retained: 0,
  };
  let cancelled = false;
  const parent = createScriptedPorts({
    generate: [
      proposals(call('parent-call', RESEARCH, REQUEST)),
      answer(totalSteps < 5 ? 'Research incomplete.' : 'Use the blue lamp.'),
    ],
  });
  const parentPorts = {
    ...parent.ports,
    async generateStep(req) {
      record.order.push(req.stepId);
      record.used += 1;
      return parent.ports.generateStep(req);
    },
    isCancelled: () => cancelled,
    async invokeTool(invocation) {
      record.order.push(invocation.effectKey);
      // A test-only reservation: one parent final step must remain, child requires 3.
      if (totalSteps - record.used - 1 < 3)
        return { kind: 'recoverable', code: 'insufficient-capacity' };
      record.childStarts += 1;
      const firstCall =
        scenario === 'hidden-tool'
          ? EDIT
          : scenario === 'recursive'
            ? RESEARCH
            : READ;
      const child = createScriptedPorts({
        generate: [
          proposals(
            call('child-1', firstCall, {
              view: scenario === 'unauthorized' ? 'foreign' : 'adopted-a',
              doc: 'distractor',
            }),
          ),
          scenario === 'unknown'
            ? { kind: 'unknown', code: 'fixture-possible-send' }
            : proposals(
                call('child-2', READ, { view: 'adopted-a', doc: 'lighthouse' }),
              ),
          objectAnswer(report),
        ],
      });
      let readEvidence = false;
      const outcome = await runTurn(
        childDefinition,
        createAdmitted({
          taskId: 'task-1',
          runId: 'run-1',
          turnId: `${invocation.effectKey}:child`,
          mission: 'Investigate the assigned collection.',
          userInput: invocation.input.objective,
          scopeRef: 'scope-adopted-a',
          completedTurns: [],
          limits: { maxSteps: 3, maxToolAttempts: 2 },
        }),
        {
          ...child.ports,
          isCancelled: () => cancelled,
          async generateStep(req) {
            record.order.push(req.stepId);
            record.used += 1;
            return child.ports.generateStep(req);
          },
          async invokeTool(inv) {
            record.reads.push(inv);
            if (inv.input.view !== 'adopted-a')
              return { kind: 'denied', code: 'not-authorized', effect: 'none' };
            if (scenario === 'cancel') {
              cancelled = true;
              return { kind: 'cancelled', effect: 'none' };
            }
            if (inv.input.doc === 'lighthouse') {
              readEvidence = true;
              return ok({ ref: EVIDENCE, text: 'The lamp is blue.' });
            }
            return ok({ text: DISTRACTOR });
          },
        },
      );
      record.child = { outcome, requests: child.log.generate };
      // Explicit fake disposition: unknown generation is NOT affirmative settlement even if
      // child cleanup says settled. Real owner readback must decide this, not a code heuristic.
      if (scenario === 'unknown') {
        record.retained = 1;
        return {
          kind: 'unknown',
          recoveryRef: `recover:${invocation.effectKey}`,
        };
      }
      if (cancelled) return { kind: 'cancelled', effect: 'applied' };
      if (outcome.code !== 'ok')
        return { kind: 'failed', code: 'child-stopped', effect: 'applied' };
      if (
        scenario === 'revoked' ||
        !validReport(outcome.object, readEvidence)
      ) {
        return { kind: 'failed', code: 'report-refused', effect: 'applied' };
      }
      return ok(outcome.object);
    },
  };
  const outcome = await runTurn(
    parentDefinition,
    createAdmitted({
      turnId: 'parent',
      mission: 'Write the passage.',
      userInput: PARENT_PRIVATE,
      scopeRef: 'scope-root',
      limits: { maxSteps: 2, maxToolAttempts: 2 },
    }),
    parentPorts,
  );
  return { outcome, record, parent: parent.log.generate };
}

test('direct exact lookup needs two model steps and no child', async () => {
  const scripted = createScriptedPorts({
    generate: [proposals(call('d1', READ)), answer('Blue.')],
    invoke: [ok({ ref: EVIDENCE, text: 'The lamp is blue.' })],
  });
  const result = await runTurn(
    createDefinition({ tools: [[READ, 'read']] }),
    createAdmitted(),
    scripted.ports,
  );
  assert.equal(result.code, 'ok');
  assert.deepEqual([result.steps, result.toolAttempts], [2, 1]);
});

test('real nested turns share task/run but not turn IDs or active context; only report returns', async () => {
  const { outcome, record, parent } = await delegated();
  assert.equal(outcome.code, 'ok');
  assert.equal(record.child.outcome.code, 'ok');
  assert.equal(outcome.taskId, record.child.outcome.taskId);
  assert.equal(outcome.runId, record.child.outcome.runId);
  assert.notEqual(outcome.turnId, record.child.outcome.turnId);
  assert.equal(record.childStarts, 1);
  assert.equal(record.used, 5);
  assert.deepEqual(record.order, [
    'parent:s1',
    'parent:e0',
    'parent:e0:child:s1',
    'parent:e0:child:s2',
    'parent:e0:child:s3',
    'parent:s2',
  ]);
  assert.deepEqual(record.child.requests[0].exposure, [READ]);
  assert.deepEqual(record.child.requests[2].exposure, []);
  assert.equal(record.child.requests[2].finalOnly, true);
  assert.equal(parent[1].finalOnly, true);
  assert.ok(JSON.stringify(record.child.requests).includes(DISTRACTOR));
  assert.ok(!JSON.stringify(record.child.requests).includes(PARENT_PRIVATE));
  assert.ok(!JSON.stringify(parent).includes(DISTRACTOR));
  assert.ok(JSON.stringify(parent[1].messages).includes('The lamp is blue.'));
  assert.ok(JSON.stringify(parent[1].messages).includes('v7'));
  assert.deepEqual(outcome.effects.knownEffectIds, ['parent:e0']);
});

for (const scenario of ['hidden-tool', 'recursive', 'unauthorized']) {
  test(`${scenario}: fail closed, no parent continuation`, async () => {
    const { outcome, record, parent } = await delegated({ scenario });
    assert.equal(outcome.code, 'effect-failed');
    assert.equal(parent.length, 1);
    assert.equal(
      record.child.outcome.code,
      scenario === 'unauthorized' ? 'effect-denied' : 'invalid-proposal',
    );
    assert.equal(record.reads.length, scenario === 'unauthorized' ? 1 : 0);
  });
}

for (const [label, report] of [
  ['malformed', { ...REPORT, extra: true }],
  [
    'oversized',
    {
      ...REPORT,
      findings: [{ claim: 'x'.repeat(2000), evidence: [EVIDENCE] }],
    },
  ],
  [
    'foreign ref',
    {
      ...REPORT,
      findings: [
        { claim: 'Wrong', evidence: [{ ...EVIDENCE, view: 'foreign' }] },
      ],
    },
  ],
  [
    'wrong version',
    {
      ...REPORT,
      findings: [
        { claim: 'Wrong', evidence: [{ ...EVIDENCE, versionId: 'latest' }] },
      ],
    },
  ],
]) {
  test(`${label} report is refused after known expense, no false no-effect recovery`, async () => {
    const { outcome, record, parent } = await delegated({ report });
    assert.equal(record.child.outcome.code, 'ok'); // core doesn't validate the consumer's schema
    assert.equal(outcome.code, 'effect-failed');
    assert.deepEqual(outcome.effects.knownEffectIds, ['parent:e0']);
    assert.equal(parent.length, 1);
  });
}

test('current disclosure denial after otherwise valid child report', async () => {
  const { outcome, record, parent } = await delegated({ scenario: 'revoked' });
  assert.equal(record.child.outcome.code, 'ok');
  assert.equal(outcome.code, 'effect-failed');
  assert.equal(parent.length, 1);
});

test('insufficient child capacity does not start child; parent final reserve remains', async () => {
  const { outcome, record, parent } = await delegated({ totalSteps: 4 });
  assert.equal(outcome.code, 'ok');
  assert.equal(record.childStarts, 0);
  assert.equal(record.used, 2);
  assert.equal(parent[1].finalOnly, true);
  assert.deepEqual(outcome.effects.knownEffectIds, []);
});

test('unresolved child generation retains exposure, despite turn-local settled cleanup', async () => {
  const { outcome, record, parent } = await delegated({ scenario: 'unknown' });
  assert.equal(record.child.outcome.code, 'generation-unresolved');
  assert.equal(record.child.outcome.cleanup, 'settled');
  assert.equal(record.retained, 1);
  assert.equal(outcome.code, 'unknown-effect');
  assert.equal(outcome.cleanup, 'quarantined');
  assert.deepEqual(outcome.effects.unresolvedEffectRefs, ['recover:parent:e0']);
  assert.equal(parent.length, 1);
});

test('cancellation stops child and parent; known fixture expense remains', async () => {
  const { outcome, record, parent } = await delegated({ scenario: 'cancel' });
  assert.equal(record.child.outcome.code, 'cancelled');
  assert.equal(outcome.code, 'cancelled');
  assert.deepEqual(outcome.effects.knownEffectIds, ['parent:e0']);
  assert.equal(parent.length, 1);
});
