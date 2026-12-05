// AGF-05 T02: joint in-process proof cases for E1-A. Run only through `pnpm test:agent-turn` (loopback-only
// network namespace, empty environment). The offline guard and the helpers live in ./agent-turn/fixtures.ts.
// Synthetic Usage only: the modeled port is NOT money evidence (C01).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { openProposalLane } from '../../dist/execution/execute-generation.js';
import {
  EXECUTOR,
  TASK_ID,
  buildAgent,
  calls,
  createPortRecord,
  groupId,
  groupToolName,
  hang,
  httpError,
  inMemorySkillRefs,
  inspect,
  loadSkillSource,
  networkAttempts,
  object,
  openRouter,
  researchFrames,
  runOne,
  text,
  toolResults,
  v4CallWithMetadata,
  v4Calls,

  v4Model,
  v4Text,
  type Json,
  type V4Content,
} from './agent-turn/fixtures.ts';

const toolNames = (body: Json): string[] =>
  ((body['tools'] ?? []) as Json[]).map((t) => t['function']['name'] as string);
const researchCalls = [
  'load_skill_v1',
  'read_skill_resource_v1',
  'read_record_v1',
];

describe('1 research with skill', () => {
  it('4 POSTs, 4 attempts, 1 activation, 2 reads, owner closed', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter(researchFrames());
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'ok');
    assert.equal(run.outcome?.status, 'completed');
    assert.equal(run.outcome?.steps, 4);
    assert.equal(run.outcome?.toolAttempts, 4);
    assert.equal(wire.posts(), 4);
    assert.equal(wire.remaining(), 0);
    assert.deepEqual(
      run.attempts.map((a) => a.toolName),
      ['load_skill_v1', 'read_skill_resource_v1', 'read_record_v1', 'read_record_v1'],
    );
    assert.equal(run.attempts.filter((a) => a.toolName === 'load_skill_v1').length, 1);
    assert.equal(agent.research?.counters.reads, 2);
    assert.equal(agent.research?.counters.searches, 0);
    assert.deepEqual(run.effects, { known: [], unresolved: [] });
    assert.equal(run.record.log.invokes, 4);
    assert.equal(run.record.log.settles.length, 4);
    assert.equal(run.record.state.logical, 4);
    assert.equal(run.record.state.physical, 4);
    assert.equal(run.record.state.inFlight, false);
    assert.equal(run.closed, run.record.log.closes[0]);
    assert.equal(run.record.state.closed, true);
    assert.equal(run.outcome?.cleanup, 'settled');
    // The last step offers no tools and the earlier ones do.
    assert.equal(toolNames(wire.bodies[3] as Json).length, 0);
    assert.ok(toolNames(wire.bodies[0] as Json).includes('load_skill_v1'));
    // Serial batch: both reads replayed in the step-4 body.
    assert.equal(toolResults(wire.bodies[3] as Json).length, 4);
    assert.equal(networkAttempts(), 0);
    assert.ok(researchCalls.length === 3);
  });
  it('skill digest from the directory source equals the digest from in-memory bytes', async () => {
    const source = await loadSkillSource();
    const fromDirectory = source.list().map((b) => `${b.ref.name}:${b.ref.digest}`).sort();
    const fromMemory = inMemorySkillRefs().map((r) => `${r.name}:${r.digest}`).sort();
    assert.deepEqual(fromDirectory, fromMemory);
    assert.equal(fromDirectory.length, 2);
  });
});

describe('2 editing with skill', () => {
  it('4 POSTs, 3 attempts, one mutation with one effect', async () => {
    const agent = await buildAgent({ kind: 'editing' });
    const wire = openRouter([
      calls(['c1', 'load_skill_v1', '{"name":"scoped-revision"}']),
      calls(['c2', 'read_editable_v1', '{"recordId":"doc-1"}']),
      calls(['c3', 'replace_label_v1', '{"recordId":"doc-1","expectedRevision":3,"label":"New label"}']),
      text('Label replaced.'),
    ]);
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'ok');
    assert.equal(run.outcome?.steps, 4);
    assert.equal(run.outcome?.toolAttempts, 3);
    assert.equal(wire.posts(), 4);
    assert.equal(agent.editing?.counters.writes, 1);
    assert.equal(agent.editing?.counters.reads, 1);
    assert.equal(run.effects?.known.length, 1);
    assert.deepEqual(run.effects?.unresolved, []);
    assert.equal(agent.editing?.records.get('doc-1')?.label, 'New label');
    assert.equal(agent.editing?.records.get('doc-1')?.revision, 4);
    assert.equal(agent.editing?.slot.bound?.state, 'applied');
    assert.equal(agent.editing?.slot.bound?.receiptRef, 'receipt:intent:doc-1');
    assert.equal(run.closed !== undefined, true);
    assert.equal(networkAttempts(), 0);
  });
  it('stale revision: error-json is replayed, re-read, then one commit', async () => {
    const agent = await buildAgent({ kind: 'editing', limits: { maxSteps: 6, maxToolCalls: 6 } });
    const wire = openRouter([
      calls(['c1', 'load_skill_v1', '{"name":"scoped-revision"}']),
      calls(['c2', 'replace_label_v1', '{"recordId":"doc-1","expectedRevision":2,"label":"New label"}']),
      inspect(
        (body) => {
          const last = toolResults(body).at(-1) as Json;
          assert.match(JSON.stringify(last), /stale-revision/);
        },
        calls(['c3', 'read_editable_v1', '{"recordId":"doc-1"}']),
      ),
      calls(['c4', 'replace_label_v1', '{"recordId":"doc-1","expectedRevision":3,"label":"New label"}']),
      text('Done.'),
    ]);
    const run = await runOne({
      agent,
      wire,
      limits: { maxSteps: 6, maxToolAttempts: 6 },
    });
    assert.equal(run.outcome?.code, 'ok', JSON.stringify(run.outcome));
    assert.equal(wire.posts(), 5);
    assert.equal(agent.editing?.counters.writes, 1);
    assert.equal(run.effects?.known.length, 1);
    assert.equal(run.outcome?.toolAttempts, 4);
  });
});

describe('structured object terminal', () => {
  const read = (id: string, rec: string) => calls([id, 'read_record_v1', JSON.stringify({ id: rec })]);
  it('valid object completes at the final-only step', async () => {
    const agent = await buildAgent({ kind: 'research', terminal: 'object' });
    const wire = openRouter([read('c1', 'rec-a'), read('c2', 'rec-b'), read('c3', 'rec-a'), object({ label: 'Alpha' })]);
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'ok', JSON.stringify(run.outcome));
    assert.deepEqual(run.outcome?.object, { label: 'Alpha' });
    assert.equal(wire.posts(), 4);
    assert.equal(run.outcome?.toolAttempts, 3);
    assert.equal(run.record.state.closed, true);
  });
  it('an object before the final-only step is invalid-answer', async () => {
    const agent = await buildAgent({ kind: 'research', terminal: 'object' });
    const wire = openRouter([object({ label: 'Alpha' })]);
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'invalid-answer', JSON.stringify(run.outcome));
    assert.equal(run.outcome?.object, undefined);
    assert.equal(run.record.state.closed, true);
  });
  it('a schema-invalid object at the final-only step is refused by the lane (generation-failed)', async () => {
    const agent = await buildAgent({ kind: 'research', terminal: 'object' });
    const wire = openRouter([read('c1', 'rec-a'), read('c2', 'rec-b'), read('c3', 'rec-a'), object({ label: '' })]);
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'generation-failed', JSON.stringify(run.outcome));
    assert.equal(run.outcome?.object, undefined);
    assert.equal(run.observations.at(-1)?.kind, 'failed');
  });
});

describe('3 discovery stress (10 groups x 10 tools)', () => {
  const limits = { maxSteps: 4, maxToolCalls: 4 };
  it('select A, select B, read via B, final; no A or hidden schema after the switch', async () => {
    const agent = await buildAgent({ kind: 'research', stress: true, limits });
    const a = groupId(1);
    const b = groupId(2);
    const wire = openRouter([
      calls(['c1', 'select_tool_group_v1', JSON.stringify({ groupId: a })]),
      calls(['c2', 'select_tool_group_v1', JSON.stringify({ groupId: b })]),
      calls(['c3', groupToolName(2, 3), '{"key":"k"}']),
      text('done'),
    ]);
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'ok', JSON.stringify(run.outcome));
    assert.equal(wire.posts(), 4);
    assert.equal(run.outcome?.toolAttempts, 3);
    const names = wire.bodies.map(toolNames);
    assert.ok(!names[0]?.some((n) => n.startsWith('cat_')), 'no group tool before selection');
    assert.ok(names[1]?.includes(groupToolName(1, 1)));
    assert.ok(!names[2]?.some((n) => n.startsWith('cat_g01_')), 'A-only tools hidden after switch');
    assert.ok(names[2]?.includes(groupToolName(2, 3)));
    assert.ok(!names[2]?.some((n) => n.startsWith('cat_g03_')));
    assert.equal(names[3]?.length, 0);
    assert.deepEqual(agent.catalog, { [groupToolName(2, 3)]: 1 });
    assert.equal(run.effects?.known.length, 0);
  });
  it('same-response selector plus tool batch is refused with zero effects', async () => {
    const agent = await buildAgent({ kind: 'research', stress: true, limits });
    const wire = openRouter([
      calls(
        ['c1', 'select_tool_group_v1', JSON.stringify({ groupId: groupId(1) })],
        ['c2', groupToolName(1, 1), '{"key":"k"}'],
      ),
    ]);
    const run = await runOne({ agent, wire });
    // The lane refuses the unexposed group tool in the same response before the core sees a proposal.
    assert.equal(run.outcome?.code, 'generation-failed', JSON.stringify(run.outcome));
    assert.deepEqual(run.observations[0], { kind: 'failed', code: 'unsupported-content' });
    assert.equal(wire.posts(), 1);
    assert.equal(run.attempts.length, 0);
    assert.deepEqual(agent.catalog, {});
    assert.equal(run.outcome?.toolAttempts, 0);
    assert.equal(run.record.state.closed, true);
  });
});

describe('4 early completion and hard final-only step', () => {
  it('completes in one request with no tools used', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([text('Nothing to do.')]);
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'ok');
    assert.equal(run.outcome?.steps, 1);
    assert.equal(run.outcome?.toolAttempts, 0);
    assert.equal(wire.posts(), 1);
    assert.equal(run.attempts.length, 0);
  });
  it('the last reserved step offers no tools; a tool call there is refused by the lane (generation-unresolved)', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([
      calls(['c1', 'read_record_v1', '{"id":"rec-a"}']),
      calls(['c2', 'read_record_v1', '{"id":"rec-b"}']),
      calls(['c3', 'read_record_v1', '{"id":"rec-a"}']),
      calls(['c4', 'read_record_v1', '{"id":"rec-b"}']),
    ]);
    const run = await runOne({ agent, wire });
    assert.equal(wire.posts(), 4);
    assert.equal(toolNames(wire.bodies[3] as Json).length, 0);
    assert.ok(run.requests[3]?.finalOnly);
    assert.equal(run.outcome?.code, 'generation-unresolved');
    assert.equal(run.observations[3]?.kind, 'unknown');
    assert.equal(agent.research?.counters.reads, 3);
    assert.equal(run.outcome?.toolAttempts, 3);
  });
  it('no send when the remaining deadline is already exhausted', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([text('never')]);
    const run = await runOne({ agent, wire, deadlineMs: -1 });
    assert.equal(run.outcome?.code, 'deadline');
    assert.equal(wire.posts(), 0);
    assert.equal(run.record.log.reserves.length, 0);
    assert.equal(run.outcome?.steps, 0);
    assert.equal(run.record.state.closed, true);
  });
  it('inside the final-time reserve only the final-only step is offered', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([text('short answer')]);
    const run = await runOne({ agent, wire, deadlineMs: 500 });
    assert.equal(run.outcome?.code, 'ok');
    assert.equal(wire.posts(), 1);
    assert.ok(run.requests[0]?.finalOnly);
    assert.equal(toolNames(wire.bodies[0] as Json).length, 0);
  });
});

describe('5 failure and admission matrix', () => {
  const rec = (id: string, r = 'rec-a'): [string, string, string] => [id, 'read_record_v1', JSON.stringify({ id: r })];
  const zeroEffects = (run: Awaited<ReturnType<typeof runOne>>, agent: Awaited<ReturnType<typeof buildAgent>>): void => {
    assert.equal(run.attempts.length, 0);
    assert.equal(agent.research?.counters.reads, 0);
    assert.deepEqual(run.effects, { known: [], unresolved: [] });
    assert.equal(run.outcome?.toolAttempts, 0);
    assert.equal(run.record.state.closed, true);
    assert.equal(run.record.state.inFlight, false);
  };
  it('unknown tool: zero effects, one POST', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([calls(['c1', 'delete_everything_v1', '{}']), text('never')]);
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'generation-failed');
    assert.equal(wire.posts(), 1);
    zeroEffects(run, agent);
  });
  it('malformed arguments: zero effects', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([calls(['c1', 'read_record_v1', '{"id":']), text('never')]);
    const run = await runOne({ agent, wire });
    assert.notEqual(run.outcome?.code, 'ok');
    assert.equal(wire.posts(), 1);
    zeroEffects(run, agent);
  });
  it('schema-invalid arguments: zero effects of the tool body', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([calls(['c1', 'read_record_v1', '{"id":"rec-a","extra":1}']), text('recovered')]);
    const run = await runOne({ agent, wire });
    assert.equal(agent.research?.counters.reads, 0);
    assert.deepEqual(run.effects, { known: [], unresolved: [] });
    assert.equal(run.record.state.closed, true);
  });
  it('duplicate call ids in one batch: the OpenRouter adapter renames the second id (core never sees a duplicate)', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([calls(rec('dup'), rec('dup', 'rec-b')), text('done')]);
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'ok');
    const ids = (run.observations[0] as unknown as { calls: { toolCallId: string }[] }).calls.map((c) => c.toolCallId);
    assert.equal(ids[0], 'dup');
    assert.notEqual(ids[1], 'dup');
    assert.equal(agent.research?.counters.reads, 2);
  });
  it('duplicate call ids in one batch from a typed V4 model: lane refuses (generation-failed), zero effects', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const v4 = v4Model([v4Calls(['dup', 'read_record_v1', { id: 'rec-a' }], ['dup', 'read_record_v1', { id: 'rec-b' }]), v4Text('never')]);
    const run = await runOne({ agent, model: v4.model });
    assert.equal(run.outcome?.code, 'generation-failed', JSON.stringify(run.outcome));
    assert.equal(run.observations[0]?.kind, 'failed');
    assert.equal(v4.counts.doGenerate, 1);
    zeroEffects(run, agent);
  });
  it('a call id reused in a later step: duplicate-conflict, one read only', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([calls(rec('same')), calls(rec('same', 'rec-b')), text('never')]);
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'duplicate-conflict');
    assert.equal(wire.posts(), 2);
    assert.equal(agent.research?.counters.reads, 1);
    assert.equal(run.outcome?.toolAttempts, 1);
  });
  it('excess batch (3 calls over the per-step limit): zero effects', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([calls(rec('a'), rec('b', 'rec-b'), rec('c')), text('never')]);
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'invalid-proposal');
    assert.equal(wire.posts(), 1);
    zeroEffects(run, agent);
  });
  it('rights revoked before the call: effect-denied, no further send', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([calls(rec('a')), text('never')]);
    const run = await runOne({
      agent,
      wire,
      hooks: { beforeInvoke: () => void (agent.research!.scope.active = false) },
    });
    assert.equal(run.outcome?.code, 'effect-denied');
    assert.equal(run.outcome?.status, 'denied');
    assert.equal(wire.posts(), 1);
    assert.equal(run.attempts[0]?.outcome.kind, 'denied');
    assert.deepEqual(run.effects?.known, []);
    assert.equal(run.record.state.closed, true);
  });
  it('rights revoked between the two reads of a batch: second read denied', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([calls(rec('a'), rec('b', 'rec-b')), text('never')]);
    const run = await runOne({
      agent,
      wire,
      hooks: { afterInvoke: () => void (agent.research!.scope.active = false) },
    });
    assert.equal(run.outcome?.code, 'effect-denied');
    assert.equal(run.outcome?.toolAttempts, 2);
    assert.equal(wire.posts(), 1);
    assert.equal(run.attempts[0]?.outcome.kind, 'ok');
  });
  it('recoverable error-json is replayed to the model and the loop continues', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([
      calls(rec('a', 'rec-missing')),
      inspect((body) => {
        const results = toolResults(body);
        assert.equal(results.length, 1);
        assert.match(JSON.stringify(results[0]), /not-available/);
      }, text('Reported the limitation.')),
    ]);
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'ok');
    assert.equal(wire.posts(), 2);
    assert.equal(run.attempts[0]?.outcome.kind, 'recoverable');
  });
  const replace = '{"recordId":"doc-1","expectedRevision":3,"label":"New label"}';
  const editFrames = (final = text('never')) => [
    calls(['c1', 'read_editable_v1', '{"recordId":"doc-1"}']),
    calls(['c2', 'replace_label_v1', replace]),
    final,
  ];
  it('committed write with lost acknowledgement: unknown-effect hold, no re-execution', async () => {
    const agent = await buildAgent({ kind: 'editing', editing: { loseAck: true } });
    const wire = openRouter(editFrames());
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'unknown-effect');
    assert.equal(run.outcome?.status, 'failed');
    assert.equal(run.outcome?.cleanup, 'quarantined');
    assert.equal(wire.posts(), 2);
    assert.equal(agent.editing?.counters.writes, 1);
    assert.equal(run.effects?.unresolved.length, 1);
    assert.deepEqual(run.effects?.known, []);
    assert.equal(agent.editing?.slot.bound?.state, 'unknown');
    assert.equal(run.record.state.closed, true);
  });
  it('failure after a known commit preserves the receipt', async () => {
    const agent = await buildAgent({ kind: 'editing', editing: { corruptProjection: true } });
    const wire = openRouter(editFrames());
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'effect-failed');
    assert.equal(agent.editing?.counters.writes, 1);
    assert.equal(run.effects?.known.length, 1);
    assert.equal(agent.editing?.slot.bound?.receiptRef, 'receipt:intent:doc-1');
    assert.equal(wire.posts(), 2);
  });
  it('cancellation after the commit keeps the applied effect and stops', async () => {
    const controller = new AbortController();
    const agent = await buildAgent({ kind: 'editing', editing: { afterCommit: () => controller.abort() } });
    const wire = openRouter(editFrames());
    const run = await runOne({ agent, wire, controller });
    assert.equal(run.outcome?.code, 'cancelled');
    assert.equal(agent.editing?.counters.writes, 1);
    assert.equal(run.effects?.known.length, 1);
    assert.equal(wire.posts(), 2);
    assert.equal(run.record.state.closed, true);
  });
  const boundary = (name: 'beforeGenerate' | 'afterGenerate' | 'beforeInvoke' | 'afterInvoke', at: number) =>
    it(`cancellation at ${name} (${at}) leaves a closed owner and settled attempts`, async () => {
      const controller = new AbortController();
      const agent = await buildAgent({ kind: 'research' });
      const wire = openRouter(researchFrames());
      const hooks = {
        [name]: (...args: unknown[]) => {
          const ordinal = typeof args[1] === 'number' ? args[1] : (args[0] as { ordinal?: number } | undefined)?.ordinal;
          if (name === 'afterInvoke' || name === 'beforeInvoke') {
            if (agentInvokes++ === at) controller.abort();
          } else if (ordinal === at) controller.abort();
        },
      };
      let agentInvokes = 0;
      const run = await runOne({ agent, wire, controller, hooks });
      assert.equal(run.outcome?.code, 'cancelled', JSON.stringify(run.outcome));
      assert.equal(run.outcome?.status, 'cancelled');
      assert.equal(run.record.state.closed, true);
      assert.equal(run.record.state.inFlight, false);
      assert.equal(run.record.log.settles.length, run.record.log.binds);
      assert.equal(run.outcome?.cleanup, 'settled');
      assert.ok(wire.posts() <= 4);
      assert.deepEqual(run.effects?.unresolved, []);
    });
  boundary('beforeGenerate', 2);
  boundary('afterGenerate', 2);
  boundary('beforeInvoke', 1);
  boundary('afterInvoke', 1);
  it('duplicate owner: no send, no tool, no turn', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter(researchFrames());
    const run = await runOne({ agent, wire, existingOwner: true });
    assert.equal(run.opened, 'observation-only');
    assert.equal(run.outcome, undefined);
    assert.equal(run.record.log.reserves.length, 0);
    assert.equal(run.record.log.closes.length, 0);
    assert.equal(wire.posts(), 0);
    assert.equal(run.record.log.binds, 0);
    assert.equal(run.record.log.invokes, 0);
    assert.equal(agent.research?.counters.reads, 0);
  });
});

describe('6 lane and port', () => {
  for (const status of [400, 429, 500]) {
    it(`HTTP ${status}: exactly one POST for the logical step, no resend`, async () => {
      const agent = await buildAgent({ kind: 'research' });
      const wire = openRouter([httpError(status), text('must not be requested')]);
      const run = await runOne({ agent, wire });
      assert.equal(wire.posts(), 1);
      assert.equal(wire.remaining(), 1);
      assert.notEqual(run.outcome?.code, 'ok');
      assert.equal(run.outcome?.steps, 1);
      assert.equal(run.attempts.length, 0);
      assert.equal(run.record.log.invokes, 1);
      assert.equal(run.record.log.settles.length, 1);
      assert.equal(run.record.state.inFlight, false);
      assert.equal(run.record.state.closed, true);
    });
  }
  it('a hung call is cut at the attempt cap with one POST', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([hang, text('never')]);
    const run = await runOne({ agent, wire, policy: { attemptCapMs: 100 } });
    assert.equal(wire.posts(), 1);
    assert.notEqual(run.outcome?.code, 'ok');
    assert.equal(run.record.state.inFlight, false);
    assert.equal(run.record.state.closed, true);
    assert.equal(run.attempts.length, 0);
  });
  it('a lost settlement acknowledgement leaves a sticky stop and the next step is refused', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter(researchFrames());
    let settles = 0;
    const run = await runOne({
      agent,
      wire,
      settle: () => (++settles === 2 ? { kind: 'ack-unknown' } : undefined),
    });
    assert.notEqual(run.outcome?.code, 'ok');
    assert.equal(run.record.state.sticky, 'ack-unknown');
    assert.equal(wire.posts(), 2);
    assert.equal(run.record.log.invokes, 2);
    assert.equal(run.record.state.closed, true);
  });
  it('a closed owner refuses further steps with no send', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([text('first'), text('second')]);
    const first = await runOne({ agent, wire });
    assert.equal(first.outcome?.code, 'ok');
    assert.equal(first.closed, 'closed');
    const template = first.requests[0];
    assert.ok(template);
    // Rebind a fresh logical id against the same, now closed, record: bindStep denies it.
    const bound = await first.record.ports.bindStep('op-1', EXECUTOR, 'turn-1:s9:a1');
    assert.deepEqual(bound, { kind: 'denied', reason: 'closed' });
    assert.equal(wire.posts(), 1);
    assert.equal(wire.remaining(), 1);
  });
  it('a closed owner: the owner handle itself refuses a step', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter([text('first'), text('second')]);
    const record = createPortRecord(wire.model, { selectTools: () => undefined });
    const controller = new AbortController();
    const opened = await openProposalLane(TASK_ID, record.recorded, record.ports, EXECUTOR, controller.signal);
    assert.equal(opened.kind, 'owner');
    if (opened.kind !== 'owner') return;
    const probe = await runOne({ agent, wire: openRouter([text('template')]) });
    const template = probe.requests[0];
    assert.ok(template);
    assert.equal(await opened.close(), 'closed');
    const refused = await opened.step({ ...template, stepId: 'x:s1', logicalAttemptId: 'x:s1:a1' });
    assert.notEqual(refused.kind, 'answer');
    assert.notEqual(refused.kind, 'proposals');
    assert.equal(wire.posts(), 0);
    assert.equal(record.log.invokes, 0);
  });
  it('a second, independent typed V4 model completes the same research turn through the same core', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const v4 = v4Model([
      v4Calls(['c1', 'load_skill_v1', { name: 'evidence-review' }]),
      v4Calls(['c2', 'read_skill_resource_v1', { name: 'evidence-review', path: 'references/rubric.md' }]),
      v4Calls(['c3', 'read_record_v1', { id: 'rec-a' }], ['c4', 'read_record_v1', { id: 'rec-b' }]),
      v4Text('Alpha holds; beta is inconclusive.'),
    ]);
    const run = await runOne({ agent, model: v4.model });
    assert.equal(run.outcome?.code, 'ok', JSON.stringify(run.outcome));
    assert.equal(run.outcome?.steps, 4);
    assert.equal(run.outcome?.toolAttempts, 4);
    assert.equal(v4.counts.doGenerate, 4);
    assert.equal(v4.counts.doStream, 0);
    assert.equal(v4.remaining(), 0);
    assert.equal(agent.research?.counters.reads, 2);
    assert.equal(run.record.state.closed, true);
    assert.equal(run.counters.network, 0);
  });
});

describe('7 native provider continuation (AGF-05-R01)', () => {
  it('the research turn completes unmodified; the continuation request is the adapter's own replay (the empty part-level marker is not sent by 3.1.0)', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const wire = openRouter(researchFrames());
    const run = await runOne({ agent, wire });
    assert.equal(run.outcome?.code, 'ok', JSON.stringify(run.outcome));
    assert.equal(run.outcome?.steps, 4);
    assert.equal(wire.posts(), 4);
    const assistants = ((wire.bodies[1] as Json)['messages'] as Json[]).filter((m) => m['role'] === 'assistant');
    assert.equal(assistants.length, 1);
    const sent = assistants[0] as Json;
    // The OpenRouter provider serializes `reasoning_details` only when nonempty, so the empty marker is
    // admitted by the core and replayed as a plain assistant tool-call message (no reasoning state on the wire).
    assert.equal('reasoning_details' in sent, false, JSON.stringify(sent));
    assert.equal(sent['tool_calls'].length, 1);
    // The first request carries no assistant message, so no marker can be present there.
    const first = ((wire.bodies[0] as Json)['messages'] as Json[]).filter((m) => m['role'] === 'assistant');
    assert.equal(first.length, 0);
  });
  it('the marker reaches the core byte-identical (no copy-stripping)', async () => {
    const agent = await buildAgent({ kind: 'research' });
    const run = await runOne({ agent, wire: openRouter(researchFrames()) });
    assert.equal(run.outcome?.code, 'ok');
    const first = run.observations[0];
    assert.equal(first?.kind, 'proposals');
    if (first?.kind !== 'proposals') return;
    const parts = first.responseMessages.flatMap((m) =>
      Array.isArray(m.content) ? (m.content as unknown as Record<string, unknown>[]) : [],
    );
    const toolCall = parts.find((p) => p['type'] === 'tool-call');
    assert.ok(toolCall);
    assert.deepEqual(toolCall['providerOptions'], { openrouter: { reasoning_details: [] } });
  });
  describe('other continuation state is refused after settlement', () => {
    const readArgs = { id: 'rec-a' };
    const scenarios: [string, Parameters<typeof v4CallWithMetadata>[0], V4Content?][] = [
      ['unknown provider key', { acme: { reasoning_details: [] } }],
      ['unauthorized provider configuration', { openrouter: { reasoning_details: [], provider: { order: ['x'] } } }],
      ['nonempty reasoning_details', { openrouter: { reasoning_details: [{ type: 'reasoning.text', text: 'secret' }] } }],
      ['unknown metadata key', { openrouter: { reasoning_details: [], cache: true } }],
      [
        'reasoning part in the response',
        { openrouter: { reasoning_details: [] } },
        [{ type: 'reasoning', text: 'thinking' }] as V4Content,
      ],
    ];
    for (const [name, metadata, extra] of scenarios) {
      it(name, async () => {
        const agent = await buildAgent({ kind: 'research' });
        const v4 = v4Model([v4CallWithMetadata(metadata, 'c1', 'read_record_v1', readArgs, extra), v4Text('never')]);
        const run = await runOne({ agent, model: v4.model });
        assert.equal(run.outcome?.code, 'generation-failed', JSON.stringify(run.outcome));
        assert.deepEqual(run.observations[0], { kind: 'failed', code: 'unsupported-continuation-state' });
        assert.equal(run.attempts.length, 0);
        assert.equal(agent.research?.counters.reads, 0);
        assert.equal(run.outcome?.toolAttempts, 0);
        assert.equal(v4.counts.doGenerate, 1);
        assert.equal(run.record.log.invokes, 1);
        assert.equal(run.record.log.settles.length, 1);
        assert.equal(run.record.log.settles[0]?.observation.quantity.state, 'known');
        assert.equal(run.record.state.quantity, 14);
        assert.equal(run.record.state.inFlight, false);
        assert.equal(run.record.state.closed, true);
        assert.equal(run.closed, run.record.log.closes[0]);
        assert.equal(run.counters.network, 0);
      });
    }
  });
});

describe('8 import hygiene and offline guard', () => {
  it('test sources import no agents root, workflow or src/dist deep path', () => {
    const files = ['agent-turn.test.ts', 'agent-turn/fixtures.ts'].map((f) =>
      readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'),
    );
    const specifiers = files.flatMap((source) =>
      [...source.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)].map((m) => m[1] as string),
    );
    const agents = specifiers.filter((s) => s.startsWith('@offscreen/agents'));
    assert.ok(agents.length > 0);
    for (const s of agents) {
      assert.notEqual(s, '@offscreen/agents');
      assert.ok(!s.includes('/workflow'), s);
      assert.ok(!/\/(src|dist)(\/|$)/.test(s), s);
      assert.ok(['@offscreen/agents/turn', '@offscreen/agents/composition'].includes(s), s);
    }
    for (const s of specifiers) assert.ok(!/agents\/(src|dist)\b/.test(s), s);
  });
  it('no unexpected network attempt happened', () => {
    assert.equal(networkAttempts(), 0);
    assert.equal(EXECUTOR.namespace, 'ns');
  });
});

// keep imports referenced for later groups
void [createPortRecord, hang, httpError, v4Calls, v4Model, v4Text];
