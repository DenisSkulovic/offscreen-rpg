// Specification: every call of a turn is run once and recorded; a replayed call is answered from its
// record, without stored text where none was kept (SP-54, SP-57, SP-69, SP-204, SP-229). The
// repository and the story are stubs.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { bindLocalTool } from '@offscreen/agents/composition';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createTextStore } from '@offscreen/text-versioning/store';
import { z } from 'zod';
import type { RunningAttempt } from '../../../src/story/running-attempt.types.js';
import type { ToolScope } from '../../../src/tools/story-tool.types.js';
import type {
  CallRecord,
  ToolCallRepository,
} from '../../../src/writing/turn/tool-calls/tool-call.repository.js';
import { digestCall } from '../../../src/writing/turn/tool-calls/tool-call.rules.js';
import { ToolCallService } from '../../../src/writing/turn/tool-calls/tool-call.service.js';

const texts = createTextStore();

const attempt: RunningAttempt = {
  attemptId: 'attempt',
  storyId: 'story',
  stepId: 'step',
  kind: 'opening',
  mode: 'scripted',
  actorId: 'actor',
  operationId: 'operation',
  executionRef: 'run',
  startedAt: new Date(0),
  capMicrousd: 0,
};

const scope: ToolScope = {
  attempt,
  signal: new AbortController().signal,
  own: { collectionId: 'library', edition: 0 },
  references: [],
  skillVersionIds: [],
  nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
};

const row = (state: string, resultTextId: string | null = null) => ({
  storyId: 'story',
  attemptId: 'attempt',
  effectKey: 'attempt:e0',
  tool: 'echo',
  inputDigest: 'digest',
  state,
  resultTextId,
  createdAt: '2026-12-01T00:00:00Z',
  sequence: 1,
});

interface Case {
  readonly rows?: (ReturnType<typeof row> | undefined)[];
  readonly stored?: string;
  readonly erased?: boolean;
  readonly known?: string[];
}

function serviceOver(given: Case = {}) {
  const saved: CallRecord[] = [];
  const unrun: unknown[] = [];
  let ran = 0;
  const found = [...(given.rows ?? [])];
  const records: Pick<ToolCallRepository, keyof ToolCallRepository> = {
    find: () => Promise.resolve(found.shift()),
    listKnownKeys: () => Promise.resolve(new Set(given.known)),
    saveNotInvoked: (_scope, calls) =>
      Promise.resolve(void unrun.push(...calls)),
    save: (_tx, record) => Promise.resolve(void saved.push(record)),
    attachResult: () => Promise.resolve(),
  };
  const echo = bindLocalTool(
    {
      name: 'echo',
      description: 'Echoes.',
      kind: 'read',
      inputSchema: z.strictObject({ say: z.string() }),
      outputSchema: z.object({ said: z.string() }),
    },
    (input) => {
      ran += 1;
      return Promise.resolve({ said: input.say });
    },
  );
  const { db } = scriptedDatabase();
  const service = new ToolCallService(
    [{ bind: () => Promise.resolve([echo]) }],
    records,
    {
      prepareText: (content: string) => texts.prepareText(content),
      isScopeErased: () => Promise.resolve(given.erased ?? false),
      putTexts: () => Promise.resolve({ erased: false, ids: ['result-text'] }),
      readTexts: (_tx: unknown, _storyId: string, ids: readonly string[]) =>
        Promise.resolve(
          ids.map((id) =>
            given.stored === undefined
              ? { id, state: 'missing' }
              : { id, state: 'present', text: given.stored },
          ),
        ),
    },
    {
      inTransaction: <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work),
      lockStory: () => Promise.resolve(undefined),
    },
  );
  return { service, saved, unrun, ran: () => ran };
}

const call = (toolName = 'echo') => ({
  effectKey: 'attempt:e0',
  toolName,
  input: { say: 'hi' },
  ordinal: 1,
  toolCallId: 'call',
});

const invoke = async (given: Case, toolName?: string) => {
  const made = serviceOver(given);
  const bound = await made.service.bind(scope);
  return { ...made, bound, outcome: await bound.invoke(call(toolName)) };
};

it('SP-57 a call runs, and its result is kept with its row', async () => {
  const { outcome, saved, bound } = await invoke({});
  const [record] = saved;
  assert.ok(record);
  assert.deepEqual(outcome, { kind: 'ok', output: { said: 'hi' } });
  assert.deepEqual([...bound.names], ['echo']);
  assert.equal(record.state, 'applied');
  assert.equal(record.resultTextId, 'result-text');
});

it('SP-57: a call with no stored result is answered by its state alone, and never runs again', async () => {
  for (const [state, expected] of [
    ['unknown', { kind: 'unknown', recoveryRef: 'attempt:e0' }],
    ['not_invoked', { kind: 'cancelled', effect: 'none' }],
    ['applied', { kind: 'ok', output: 'done' }],
  ] as const) {
    const { outcome, ran, saved } = await invoke({ rows: [row(state)] });
    assert.deepEqual(outcome, expected);
    assert.equal(ran(), 0);
    assert.deepEqual(saved, []);
  }
});

it('SP-57: a stored result is answered as it was, with a refusal’s named problems', async () => {
  const refused = { kind: 'recoverable', code: 'invalid-proposal' };
  const ok = { kind: 'ok', output: 'Wrote.' };
  const synthesized = { kind: 'ok', output: 'done' };
  for (const [stored, state, expected] of [
    [
      { ...refused, detail: 'atHand: none' },
      'not_invoked',
      { ...refused, detail: 'atHand: none' },
    ],
    [refused, 'applied', refused],
    [ok, 'applied', ok],
    [{ other: true }, 'applied', synthesized],
    [undefined, 'applied', synthesized],
  ] as const) {
    const { outcome } = await invoke({
      rows: [row(state, 'text')],
      ...(stored !== undefined && { stored: JSON.stringify(stored) }),
    });
    assert.deepEqual(outcome, expected);
  }
});

it('SP-57 a tool the turn does not have is recorded as not invoked and refused', async () => {
  const { outcome, saved } = await invoke({}, 'made_up');
  const [record] = saved;
  assert.ok(record);
  assert.deepEqual(outcome, { kind: 'recoverable', code: 'unknown-tool' });
  assert.equal(record.state, 'not_invoked');
  assert.equal(record.inputDigest, digestCall('made_up', { say: 'hi' }));
});

it('SP-204 work of an erased story keeps its row without its text, and the agent gets no result', async () => {
  const late = await invoke({ erased: true });
  const [kept] = late.saved;
  assert.ok(kept);
  assert.deepEqual(late.outcome, { kind: 'cancelled', effect: 'applied' });
  assert.equal(kept.resultTextId, null);
  const unknown = await invoke({ erased: true }, 'made_up');
  assert.deepEqual(unknown.outcome, { kind: 'cancelled', effect: 'none' });
});

it('SP-69 the calls of an unused answer are recorded as never run, but not twice', async () => {
  const { service, unrun } = serviceOver({ known: ['step-1:a'] });
  await service.recordNotInvoked(attempt, [
    { effectKey: 'step-1:a', tool: 'echo', input: {} },
    { effectKey: 'step-1:b', tool: 'echo', input: {} },
  ]);
  await service.recordNotInvoked(attempt, []);
  assert.deepEqual(unrun, [
    {
      effectKey: 'step-1:b',
      tool: 'echo',
      inputDigest: digestCall('echo', {}),
    },
  ]);
});
