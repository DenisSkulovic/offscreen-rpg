// Specification of TurnService: the order of a turn, its steps and batches, what each port receives
// and what every outcome becomes (AGT-1 to AGT-38, AGT-44, AGT-46, AGT-67, AGT-68, AGT-80 to AGT-89, AGT-102 to AGT-116, AGT-180 to AGT-187).
import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import type { JSONValue, ToolResultPart } from 'ai';
import {
  DEADLINE,
  EDIT_TOOLS,
  SUBMIT_TOOLS,
  answer,
  call,
  createAdmitted,
  createDefinition,
  createScriptedPorts,
  malformedAdmissions,
  objectAnswer,
  ok,
  proposals,
  read,
  unusableAdmissions,
  type DefinitionOptions,
  type Script,
} from '../../test/fixtures/turn.js';
import type {
  StepRequest,
  ToolOutcome,
  TurnPorts,
} from '../ports/ports.types.js';
import { TurnService } from './turn.service.js';

type Setup = DefinitionOptions &
  Script &
  Readonly<{ admitted?: Readonly<Record<string, unknown>> }>;

async function run({ generate, invoke, now, admitted, ...definition }: Setup) {
  const scripted = createScriptedPorts({ generate, invoke, now });
  const outcome = await new TurnService(scripted.ports).takeTurn(
    createDefinition(definition),
    createAdmitted(admitted),
  );
  return { outcome, ...scripted };
}
/** A turn given a definition or task the types refuse. */
async function runRaw(definition: unknown, admitted: unknown) {
  const scripted = createScriptedPorts();
  const service = new TurnService(scripted.ports);
  const running: unknown = Reflect.apply(
    service.takeTurn.bind(service),
    undefined,
    [definition, admitted],
  );
  const outcome: unknown = await running;
  return { outcome, events: scripted.log.events };
}

const portCalls = (r: Awaited<ReturnType<typeof run>>) => [
  r.log.generate.length,
  r.log.invoke.length,
];

function at<T>(list: readonly T[], index: number): T {
  const found = list.at(index);
  assert.ok(found !== undefined, `nothing at ${String(index)}`);
  return found;
}

const keys = (r: Awaited<ReturnType<typeof run>>) =>
  r.outcome.notInvoked.map((c) => Reflect.get(Object(c), 'key') as unknown);

/** The outputs of the tool message a request ends with. */
function outputs(request: StepRequest): ToolResultPart['output'][] {
  const last = request.messages.at(-1);
  assert.ok(last?.role === 'tool');
  return last.content.map((part) => {
    assert.ok(part.type === 'tool-result');
    return part.output;
  });
}
const errorValue = (output: ToolResultPart['output']) => {
  assert.ok(output.type === 'error-json');
  const value = output.value;
  assert.ok(
    value !== null && typeof value === 'object' && !Array.isArray(value),
  );
  return {
    code: String(Reflect.get(value, 'code')),
    detail: String(Reflect.get(value, 'detail')),
  };
};

/** The ids and names of the calls a request ends with, and those of their results. */
function labels(request: StepRequest) {
  const [said, results] = request.messages.slice(-2);
  assert.ok(said?.role === 'assistant' && typeof said.content !== 'string');
  assert.ok(results?.role === 'tool');
  const label = (part: object) => [
    String(Reflect.get(part, 'toolCallId')),
    String(Reflect.get(part, 'toolName')),
  ];
  return {
    calls: said.content.filter((p) => p.type === 'tool-call').map(label),
    results: results.content.map(label),
  };
}

/** What stands in place of an output that is too large (AGT-17). */
const noteOf = (output: ToolResultPart['output']) => {
  assert.equal(output.type, 'json');
  const value: unknown = Reflect.get(output, 'value');
  return {
    code: String(Reflect.get(Object(value), 'code')),
    detail: String(Reflect.get(Object(value), 'detail')),
  };
};

const nothing = {
  notInvoked: [],
  effects: { applied: [], unresolved: [] },
  usage: { steps: 0, toolAttempts: 0, inputTokens: 0, outputTokens: 0 },
};

// ---- Admission ---------------------------------------------------------------------------------

test('AGT-1 AGT-46 AGT-130 a completed turn resolves to the closed outcome', async () => {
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
  assert.deepEqual(portCalls(r), [2, 2]);
});

test('AGT-2 AGT-83 AGT-86 a malformed admission or definition ends with invalid-admission and calls no port', async () => {
  for (const { label, definition, admitted } of malformedAdmissions()) {
    const r = await runRaw(definition, admitted);
    assert.deepEqual(
      r.outcome,
      { code: 'invalid-admission', ...nothing },
      label,
    );
    assert.deepEqual(r.events, [], label);
  }
});

test('AGT-85 AGT-86 limits that leave no usable turn are invalid-admission before any port call', async () => {
  for (const { label, definition, admitted } of unusableAdmissions()) {
    const r = await runRaw(definition, admitted);
    assert.deepEqual(
      r.outcome,
      { code: 'invalid-admission', ...nothing },
      label,
    );
    assert.deepEqual(r.events, [], label);
  }
});

test('AGT-31 AGT-109 AGT-12 a turn ends at the most steps and tool attempts of its task', async () => {
  // 2 steps: step 2 is the last allowed, so it is final.
  const steps = await run({
    admitted: { maxSteps: 2 },
    generate: [proposals([read('c1')]), answer('done')],
    invoke: [ok()],
  });
  assert.equal(steps.outcome.code, 'ok');
  assert.equal(at(steps.log.generate, 1).finalOnly, true);
  // 1 tool attempt: a batch of 2 is refused, and after 1 call the next step is final.
  const attempts = await run({
    admitted: { maxToolAttempts: 1 },
    generate: [
      proposals([read('c1'), read('c2')]),
      proposals([read('c3')]),
      answer('done'),
    ],
    invoke: [ok()],
  });
  assert.equal(attempts.outcome.code, 'ok');
  assert.equal(attempts.log.invoke.length, 1);
  assert.equal(at(attempts.log.generate, 2).finalOnly, true);
});

test('AGT-199 AGT-86 more than 10,000 steps or tool attempts ends with invalid-admission and calls no port', async () => {
  for (const admitted of [{ maxSteps: 10_001 }, { maxToolAttempts: 10_001 }]) {
    const r = await run({ admitted });
    assert.deepEqual(r.outcome, { code: 'invalid-admission', ...nothing });
    assert.deepEqual(r.log.events, []);
  }
});

test('AGT-4 AGT-86 an initial context over a cap ends with context-limit and calls no port', async () => {
  const r = await run({ caps: { inputBytes: 10 } });
  assert.deepEqual(r.outcome, { code: 'context-limit', ...nothing });
  assert.deepEqual(r.log.events, []);
});

// ---- Steps ---------------------------------------------------------------------------------------

test('AGT-5 each step makes one generation request and a failed step is never retried', async () => {
  const r = await run({
    generate: [{ kind: 'failed', code: 'provider-down' }],
  });
  assert.equal(r.outcome.code, 'generation-failed');
  assert.deepEqual(portCalls(r), [1, 0]);
  assert.equal(r.outcome.usage.steps, 1);
});

test('AGT-6 AGT-44 a step request carries exactly the step id, context, offered tools, phase, terminal and allowances', async () => {
  const r = await run({
    generate: [proposals([read('c1')]), answer('done')],
    invoke: [ok()],
  });
  const first = at(r.log.generate, 0);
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
  assert.equal(at(r.log.generate, 1).stepId, 'turn-1:s2');
  assert.equal(first.instructions, 'You are a bounded research agent.');
  assert.deepEqual(first.exposure, ['read_doc']);
  assert.equal(first.finalOnly, false);
  assert.equal(first.terminal, 'text');
  assert.deepEqual(first.remaining, {
    deadlineAt: DEADLINE,
    inputTokens: 32_768,
    outputTokens: 896, // 1024 less the final reserve of 128
  });
});

test('AGT-1 AGT-7 AGT-87 AGT-88 AGT-89 each non-answer observation maps to its code', async () => {
  const cases = [
    [{ kind: 'failed', code: 'x' }, 'generation-failed'],
    [{ kind: 'unknown', code: 'x' }, 'generation-unresolved'],
    [{ kind: 'refused', code: 'generation-limit' }, 'generation-limit'],
    [{ kind: 'refused', code: 'capacity-limit' }, 'capacity-limit'],
    [{ kind: 'refused', code: 'context-limit' }, 'context-limit'],
    [{ kind: 'refused', code: 'route-unavailable' }, 'generation-failed'],
    [{ kind: 'cancelled', code: 'x' }, 'cancelled'],
  ] as const;
  for (const [observation, code] of cases) {
    const r = await run({ generate: [observation] });
    assert.equal(r.outcome.code, code, JSON.stringify(observation));
    assert.deepEqual(portCalls(r), [1, 0]);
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
    admitted: { maxSteps: 2, submissionAttempts: 1 },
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

test('AGT-9 AGT-67 a call of a tool that does not exist runs nothing of its batch, and each call is told which is wrong and what was offered', async () => {
  const r = await run({
    tools: EDIT_TOOLS,
    generate: [
      proposals([call('c1', 'edit_record'), call('c2', 'delete_all')]),
      answer('done'),
    ],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(portCalls(r), [2, 0]);
  const results = outputs(at(r.log.generate, 1)).map(errorValue);
  assert.equal(results.length, 2);
  for (const { code, detail } of results) {
    assert.equal(code, 'tool-not-offered');
    assert.match(detail, /call 2\b/);
    assert.doesNotMatch(detail, /call 1\b/);
    assert.match(detail, /read_record.*edit_record/);
  }
});

test('AGT-9 AGT-8 a tool that a final step holds back is refused in words under its own name, and the submission can follow', async () => {
  const r = await run({
    tools: SUBMIT_TOOLS,
    terminal: { tool: 'submit' },
    admitted: { maxSteps: 3, submissionAttempts: 2 },
    generate: [
      proposals([read('c1')]),
      proposals([read('c2')]),
      proposals([call('c3', 'submit')]),
    ],
    invoke: [ok(), ok({ proposal: 'p1' })],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(r.outcome.submitted, { proposal: 'p1' });
  assert.deepEqual(
    r.log.invoke.map((c) => c.toolCallId),
    ['c1', 'c3'],
  );
  const third = at(r.log.generate, 2);
  assert.deepEqual(third.exposure, ['submit']);
  assert.deepEqual(labels(third).calls, [['c2', 'read_doc']]);
  const { code, detail } = errorValue(at(outputs(third), 0));
  assert.equal(code, 'tool-not-offered');
  assert.match(detail, /submit/);
  assert.doesNotMatch(detail, /read_doc/);
});

test('AGT-180 a call in a step that offered no tool ends with invalid-proposal and runs nothing', async () => {
  const r = await run({
    admitted: { maxSteps: 1 },
    generate: [proposals([read('c1')])],
  });
  assert.equal(r.outcome.code, 'invalid-proposal');
  assert.deepEqual(portCalls(r), [1, 0]);
});

// ---- Proposal batches ----------------------------------------------------------------------------

test('AGT-10 a structurally invalid batch ends with invalid-proposal and runs no call', async () => {
  const batches = [
    [],
    [read('')],
    [read('x'.repeat(129))],
    [read('c1'), call('c2', 'read_doc', { blob: 'x'.repeat(2000) })], // over maxToolInputBytes
  ];
  for (const batch of batches) {
    const r = await run({ generate: [proposals(batch)] });
    assert.equal(r.outcome.code, 'invalid-proposal', String(batch.length));
    assert.equal(r.log.invoke.length, 0);
    assert.equal(r.outcome.usage.toolAttempts, 0);
  }
});

test('AGT-11 AGT-94 a call whose id was used before runs like any other, under an effect key of its own, and the model is told of no mistake', async () => {
  const r = await run({
    generate: [
      proposals([read('c1')]),
      proposals([read('c2'), read('c1')]),
      answer('done'),
    ],
    invoke: [ok({ n: 1 }), ok({ n: 2 }), ok({ n: 3 })],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(
    r.log.invoke.map((c) => [c.toolCallId, c.effectKey]),
    [
      ['c1', 'turn-1:e0'],
      ['c2', 'turn-1:e1'],
      ['c1', 'turn-1:e2'],
    ],
  );
  // Each result is that of its own call, not of the earlier one under the same id.
  assert.deepEqual(
    outputs(at(r.log.generate, 2)).map((o): unknown => Reflect.get(o, 'value')),
    [{ n: 2 }, { n: 3 }],
  );
  assert.equal(r.outcome.usage.toolAttempts, 3);
});

test('AGT-11 AGT-181 the same id twice in one batch runs both calls, and each result stands under the id of its call', async () => {
  const r = await run({
    generate: [proposals([read('c1', 'A'), read('c1', 'B')]), answer('done')],
    invoke: [ok({ n: 1 }), ok({ n: 2 })],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.equal(r.log.invoke.length, 2);
  const second = at(r.log.generate, 1);
  const { calls, results } = labels(second);
  assert.deepEqual(results, calls);
  assert.deepEqual(calls[0], ['c1', 'read_doc']);
  assert.notEqual(calls[1]?.[0], 'c1');
  assert.deepEqual(
    outputs(second).map((o): unknown => Reflect.get(o, 'value')),
    [{ n: 1 }, { n: 2 }],
  );
});

test('AGT-68 AGT-181 a replaced id is the same whenever the same answers are given', async () => {
  const setup: Setup = {
    generate: [
      proposals([read('c1')]),
      proposals([read('c1'), read('c1')]),
      answer('done'),
    ],
    invoke: [ok(), ok(), ok()],
  };
  const first = await run(setup);
  const again = await run(setup);
  assert.deepEqual(again.log.generate, first.log.generate);
});

test('AGT-187 a call id of a batch refused for a limit counts as used', async () => {
  const r = await run({
    generate: [
      proposals([read('c1'), read('c2'), read('c3')]),
      proposals([read('c3')]),
      answer('done'),
    ],
    invoke: [ok()],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.equal(r.log.invoke.length, 1);
  const ids = labels(at(r.log.generate, 2)).calls.map(([id]) => id);
  assert.notEqual(ids[0], 'c3');
});

/** Every id of the calls and of the results that a request holds, in order. */
const idsIn = (
  request: StepRequest,
  type: 'tool-call' | 'tool-result',
): string[] => {
  const parts = request.messages.flatMap<object>((message) =>
    typeof message.content === 'string' ? [] : message.content,
  );
  return parts
    .filter((part) => Reflect.get(part, 'type') === type)
    .map((part) => String(Reflect.get(part, 'toolCallId')));
};

test('AGT-181 every call in the context has an id of its own, and its result has the same', async () => {
  const r = await run({
    admitted: { maxSteps: 6, maxToolAttempts: 6 },
    generate: [
      proposals([read('c1')]),
      proposals([read('c2'), read('c1')]),
      proposals([read('c1')]),
      proposals([read('c3'), read('c3')]),
      answer('done'),
    ],
    invoke: Array.from({ length: 6 }, () => ok()),
  });
  assert.equal(r.outcome.code, 'ok');
  assert.equal(r.log.invoke.length, 6);
  const last = at(r.log.generate, 4);
  const ids = idsIn(last, 'tool-call');
  assert.equal(new Set(ids).size, 6);
  assert.deepEqual(idsIn(last, 'tool-result'), ids);
  // The ids that repeat nothing stand as the supplier gave them.
  assert.deepEqual([ids[0], ids[1], ids[4]], ['c1', 'c2', 'c3']);
  for (const id of ids) {
    assert.match(id, /^[a-zA-Z0-9_-]{1,64}$/);
  }
});

test('AGT-181 AGT-187 an id that replaced another is used too, and never meets one that the model proposes', async () => {
  const again = (request: StepRequest) => {
    const [id = ''] = idsIn(request, 'tool-call').slice(-1);
    return id;
  };
  const r = await run({
    admitted: { maxSteps: 6, maxToolAttempts: 5 },
    generate: [
      proposals([read('c1')]),
      proposals([read('c1')]),
      // The model repeats the id that it was shown, then one like the next.
      (request) => proposals([read(again(request))]),
      (request) => {
        const next = again(request).replaceAll(/\d+/g, (n) =>
          String(Number(n) + 1),
        );
        return proposals([read('c1'), read(next)]);
      },
      answer('done'),
    ],
    invoke: Array.from({ length: 5 }, () => ok()),
  });
  assert.equal(r.outcome.code, 'ok');
  assert.equal(r.log.invoke.length, 5);
  const last = at(r.log.generate, 4);
  const ids = idsIn(last, 'tool-call');
  assert.equal(new Set(ids).size, 5);
  assert.deepEqual(idsIn(last, 'tool-result'), ids);
});

test('AGT-182 a name that is no tool of the definition is sent as unknown, and nowhere as it was written', async () => {
  const input = { key: 'as written' };
  const r = await run({
    generate: [
      proposals([call('c1', 'functions.read doc', input), read('c2')]),
      answer('done'),
    ],
  });
  assert.equal(r.outcome.code, 'ok');
  const second = at(r.log.generate, 1);
  const expected = [
    ['c1', 'unknown'],
    ['c2', 'read_doc'],
  ];
  assert.deepEqual(labels(second), { calls: expected, results: expected });
  assert.doesNotMatch(JSON.stringify(second), /functions/);
  assert.match(JSON.stringify(second), /as written/);
});

test('AGT-23 AGT-181 AGT-182 a call that gets a new id and name keeps its input and its marker, and the words beside it stand', async () => {
  const marker = { openrouter: { reasoning_details: [] } };
  const part = {
    type: 'tool-call' as const,
    toolCallId: 'c1',
    toolName: 'made_up',
    input: { key: 'k' },
  };
  const r = await run({
    generate: [
      proposals([read('c1')]),
      {
        ...proposals([call('c1', 'made_up')]),
        responseMessages: [
          {
            role: 'assistant',
            content: [
              { type: 'text', text: 'I look.' },
              { ...part, providerOptions: marker },
            ],
          },
        ],
      },
      answer('done'),
    ],
    invoke: [ok()],
  });
  assert.equal(r.outcome.code, 'ok');
  const third = at(r.log.generate, 2);
  const [[toolCallId] = []] = labels(third).calls;
  assert.notEqual(toolCallId, 'c1');
  assert.deepEqual(third.messages.at(-2), {
    role: 'assistant',
    content: [
      { type: 'text', text: 'I look.' },
      { ...part, toolCallId, toolName: 'unknown', providerOptions: marker },
    ],
  });
});

test('AGT-183 AGT-33 a model that repeats its mistake for ever ends at the step limit, and uses no tool attempt', async () => {
  const r = await run({
    ...SUBMITTING,
    admitted: { submissionAttempts: 2 },
    generate: Array.from(
      { length: 5 },
      () => () => proposals([call('c1', 'made_up')]),
    ),
  });
  assert.equal(r.outcome.code, 'step-limit');
  assert.deepEqual(portCalls(r), [4, 0]);
  assert.deepEqual(
    r.log.generate.map((g) => g.finalOnly),
    [false, false, true, true],
  );
  assert.deepEqual(r.outcome.usage, {
    steps: 4,
    toolAttempts: 0,
    inputTokens: 40,
    outputTokens: 20,
  });
});

test('AGT-12 a batch that would pass the tool-attempt limit runs nothing, names what is left and the turn goes on', async () => {
  const r = await run({
    admitted: { maxToolAttempts: 3 },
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
    JSON.stringify(at(r.log.generate, 2).messages.at(-1)),
    /tool-limit.*1 more tool call.*proposed 2/,
  );
  // Under a tool terminal the reserved submission stays available.
  const reserved = await run({
    tools: SUBMIT_TOOLS,
    terminal: { tool: 'submit' },
    admitted: { maxToolAttempts: 3, submissionAttempts: 1 },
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
  assert.deepEqual(keys(r), ['turn-1:s1:c1']);
});

// ---- Tool calls ----------------------------------------------------------------------------------

test('AGT-14 AGT-44 AGT-94 calls run serially in proposal order with ordinals and effect keys counted across the task', async () => {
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

test('AGT-14 a call starts only after the call before it has resolved', async () => {
  const order: string[] = [];
  const scripted = createScriptedPorts({
    generate: [proposals([read('c1'), read('c2')]), answer('done')],
  });
  const ports: TurnPorts = {
    ...scripted.ports,
    invokeTool: async ({ toolCallId }) => {
      order.push(`start ${toolCallId}`);
      for (let turns = 0; turns < 20; turns += 1) {
        await Promise.resolve();
      }
      order.push(`end ${toolCallId}`);
      return ok();
    },
  };
  await new TurnService(ports).takeTurn(createDefinition(), createAdmitted());
  assert.deepEqual(order, ['start c1', 'end c1', 'start c2', 'end c2']);
});

test('AGT-15 AGT-96 ok and recoverable results continue as one tool message in proposal order', async () => {
  const step = proposals([read('c1', 'A'), read('c2', 'B')]);
  const r = await run({
    generate: [step, answer('done')],
    invoke: [
      ok({ text: 'alpha' }),
      { kind: 'recoverable', code: 'not-found', detail: 'B' },
    ],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(at(r.log.generate, 1).messages.slice(-2), [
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

test('AGT-5 AGT-16 a stopping tool outcome ends the turn with its code and runs no later call', async () => {
  const cases = [
    [{ kind: 'denied', code: 'x', effect: 'none' }, 'effect-denied'],
    [{ kind: 'failed', code: 'x', effect: 'none' }, 'effect-failed'],
    [{ kind: 'cancelled', effect: 'none' }, 'cancelled'],
    [{ kind: 'unknown', recoveryRef: 'r-1' }, 'unknown-effect'],
  ] as const;
  for (const [outcome, code] of cases) {
    const r = await run({
      generate: [proposals([read('c1'), read('c2')])],
      invoke: [outcome],
    });
    assert.equal(r.outcome.code, code);
    assert.deepEqual(portCalls(r), [1, 1]);
    assert.deepEqual(keys(r), ['turn-1:s1:c1']);
    assert.equal(r.outcome.answer, undefined);
  }
});

test('AGT-17 AGT-184 an ok output over the limit of one result is replaced by a note that says so, and the turn goes on', async () => {
  const blob = { blob: 'x'.repeat(5000) }; // 5011 bytes
  const r = await run({
    tools: EDIT_TOOLS,
    generate: [
      proposals([call('c1', 'read_record'), call('c2', 'edit_record')]),
      answer('done'),
    ],
    invoke: [ok(blob), ok(blob)],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(r.outcome.effects.applied, ['turn-1:e1']);
  assert.doesNotMatch(JSON.stringify(at(r.log.generate, 1)), /xxx/);
  const [readNote, writeNote] = outputs(at(r.log.generate, 1)).map(noteOf);
  for (const note of [readNote, writeNote]) {
    assert.equal(note?.code, 'result-too-large');
    assert.match(note.detail, /5011/);
    assert.match(note.detail, /4096/);
  }
  assert.doesNotMatch(String(readNote?.detail), /change was made/i);
  assert.match(
    String(writeNote?.detail),
    /change was made.*(do not|not to be) repeat/i,
  );
});

test('AGT-17 an output over what is left for all results is replaced by a note and counts nothing, so a smaller one still fits', async () => {
  const sized = (bytes: number) => ok({ blob: 'x'.repeat(bytes - 11) });
  const r = await run({
    admitted: { maxCumulativeToolResultBytes: 5000 },
    generate: [
      proposals([read('c1'), read('c2')]),
      proposals([read('c3')]),
      answer('done'),
    ],
    invoke: [sized(3000), sized(2001), sized(2000)],
  });
  assert.equal(r.outcome.code, 'ok');
  const [first, second] = outputs(at(r.log.generate, 1));
  assert.equal(first?.type, 'json');
  assert.ok(second !== undefined);
  const note = noteOf(second);
  assert.equal(note.code, 'result-too-large');
  assert.match(note.detail, /2001/);
  assert.match(note.detail, /2000/);
  assert.match(
    JSON.stringify(outputs(at(r.log.generate, 2))),
    /"blob":"x{1989}"/,
  );
});

test('AGT-185 AGT-20 an ok output that is no JSON ends with effect-failed and keeps a write effect', async () => {
  const bigint: Record<string, number> = {};
  Reflect.set(bigint, 'n', 1n);
  const r = await run({
    tools: EDIT_TOOLS,
    generate: [proposals([call('c1', 'edit_record')])],
    invoke: [ok(bigint)],
  });
  assert.equal(r.outcome.code, 'effect-failed');
  assert.deepEqual(r.outcome.effects.applied, ['turn-1:e0']);
});

test('AGT-18 what a port throws is thrown on unchanged, and no port is called again', async () => {
  const lost = new Error('lost');
  const fail = () => {
    throw lost;
  };
  const cases = [
    [{ generate: [fail] }, ['generate']],
    [
      { generate: [proposals([read('c1'), read('c2')])], invoke: [fail] },
      ['generate', 'invoke'],
    ],
  ] as const;
  for (const [script, asked] of cases) {
    const scripted = createScriptedPorts(script);
    const taken = new TurnService(scripted.ports).takeTurn(
      createDefinition(),
      createAdmitted(),
    );
    await assert.rejects(taken, (error) => error === lost);
    const calls = scripted.log.events.filter(
      (event) => event === 'generate' || event === 'invoke',
    );
    assert.deepEqual(calls, asked);
    assert.equal(scripted.log.events.at(-1), asked.at(-1));
  }
});

test('AGT-19 notInvoked lists every call that never reached the tool port, in the order proposed', async () => {
  const all = await run({
    generate: [proposals([read('c1'), read('c2')]), answer('done')],
    invoke: [ok(), ok()],
  });
  assert.deepEqual(all.outcome.notInvoked, []);
  const halted = await run({
    admitted: { maxCallsPerStep: 3 },
    generate: [proposals([read('c1'), read('c2'), read('c3')])],
    invoke: [
      (_call, control) => {
        control.cancel();
        return ok();
      },
    ],
  });
  assert.equal(halted.outcome.code, 'cancelled');
  assert.deepEqual(keys(halted), ['turn-1:s1:c1', 'turn-1:s1:c2']);
});

test('AGT-19 a batch of which no call ran is listed whole, each call with its key, tool name and input', async () => {
  const batch = [read('c1', 'A'), read('c2', 'B')];
  const listed = (step: number, ...names: string[]) =>
    names.map((toolName, i) => ({
      key: `turn-1:s${String(step)}:c${String(i)}`,
      toolName,
      input: { key: ['A', 'B'][i] },
    }));
  const cases: [string, Setup, unknown[]][] = [
    [
      'a tool that was not offered',
      {
        generate: [
          proposals([read('c1', 'A'), call('c2', 'made_up', { key: 'B' })]),
          answer('done'),
        ],
      },
      listed(1, 'read_doc', 'made_up'),
    ],
    [
      'a response that cannot be carried on',
      { generate: [{ ...proposals(batch), responseMessages: [] }] },
      listed(1, 'read_doc', 'read_doc'),
    ],
    [
      'cancelled as the answer arrived',
      {
        generate: [
          (_request, control) => {
            control.cancel();
            return proposals(batch);
          },
        ],
      },
      listed(1, 'read_doc', 'read_doc'),
    ],
    [
      'over a limit, and a later call runs',
      {
        admitted: { maxCallsPerStep: 1 },
        generate: [proposals(batch), proposals([read('c3')]), answer('done')],
        invoke: [ok()],
      },
      listed(1, 'read_doc', 'read_doc'),
    ],
  ];
  for (const [why, setup, expected] of cases) {
    const r = await run(setup);
    assert.deepEqual(r.outcome.notInvoked, expected, why);
  }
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

// ---- Model context -------------------------------------------------------------------------------

test('AGT-21 AGT-102 each step sees the instructions, one user message holding the input as written, then everything accepted, in order', async () => {
  const s1 = proposals([read('c1')]);
  const s2 = proposals([read('c2')]);
  const r = await run({
    generate: [s1, s2, answer('done')],
    invoke: [ok({ n: 1 }), { kind: 'recoverable', code: 'missing' }],
  });
  assert.equal(r.outcome.code, 'ok');
  const first = at(r.log.generate, 0).messages;
  const second = at(r.log.generate, 1).messages;
  const third = at(r.log.generate, 2).messages;
  assert.deepEqual(first, [{ role: 'user', content: 'What do A and B say?' }]);
  assert.deepEqual(second.slice(0, 1), first);
  assert.deepEqual(second[1], s1.responseMessages[0]);
  assert.equal(second[2]?.role, 'tool');
  assert.equal(third.length, 5);
  assert.deepEqual(third.slice(0, 3), second);
  assert.deepEqual(third[3], s2.responseMessages[0]);
  assert.deepEqual(outputs(at(r.log.generate, 2)), [
    { type: 'error-json', value: { code: 'missing' } },
  ]);
});

test('AGT-22 a response that does not carry exactly the proposed calls ends the turn before any call', async () => {
  const r = await run({
    generate: [{ ...proposals([read('c1')]), responseMessages: [] }],
  });
  assert.equal(r.outcome.code, 'context-incompatible');
  assert.deepEqual(portCalls(r), [1, 0]);
});

test('AGT-103 a text answer that joins the context must be an assistant text message', async () => {
  const r = await run({
    terminal: 'object',
    generate: [
      {
        ...answer('draft'),
        responseMessages: proposals([read('c1')]).responseMessages,
      },
    ],
  });
  assert.equal(r.outcome.code, 'context-incompatible');
});

test('AGT-24 AGT-74 accepted messages that take the context over a cap end with context-limit', async () => {
  const big = await run({
    caps: { stepBytes: 2000 },
    generate: [proposals([read('c1')])],
    invoke: [ok({ text: 'x'.repeat(2000) })],
  });
  assert.equal(big.outcome.code, 'context-limit');
  let deep: JSONValue = { leaf: 1 };
  for (let i = 0; i < 16; i += 1) {
    deep = { deep };
  }
  const depth = await run({
    generate: [proposals([read('c1')])],
    invoke: [ok(deep)],
  });
  assert.equal(depth.outcome.code, 'context-limit');
  const nodes = await run({
    caps: { jsonNodes: 10 },
    generate: [proposals([read('c1')])],
    invoke: [ok({ list: Array.from({ length: 10 }, (_, i) => i) })],
  });
  assert.equal(nodes.outcome.code, 'context-limit');
  const callId = await run({
    caps: { callIdBytes: 4 },
    generate: [proposals([read('c12345')])],
  });
  assert.equal(callId.outcome.code, 'invalid-proposal');
});

test('AGT-24 AGT-74 a context of exactly the step cap goes on and one byte more ends the turn', async () => {
  const script = () => ({
    generate: [proposals([read('c1')]), answer('done')],
    invoke: [ok({ text: 'é' })],
  });
  const second = at((await run(script())).log.generate, 1);
  const size = Buffer.byteLength(
    JSON.stringify({
      instructions: second.instructions,
      messages: second.messages,
    }),
  );
  const exact = await run({ ...script(), caps: { stepBytes: size } });
  assert.equal(exact.outcome.code, 'ok');
  const over = await run({ ...script(), caps: { stepBytes: size - 1 } });
  assert.equal(over.outcome.code, 'context-limit');
  assert.deepEqual(portCalls(over), [1, 1]);
});

// ---- Terminals -----------------------------------------------------------------------------------

test('AGT-26 the text terminal completes on non-empty text', async () => {
  const r = await run({ generate: [answer('An early answer.')] });
  assert.equal(r.outcome.code, 'ok');
  assert.equal(r.outcome.answer, 'An early answer.');
  assert.deepEqual(portCalls(r), [1, 0]);
});

test('AGT-27 AGT-105 the object terminal completes on an object in the final step; earlier text joins the context and forces it', async () => {
  const draft = answer('Alpha is the label.');
  const r = await run({
    terminal: 'object',
    generate: [draft, objectAnswer({ label: 'Alpha' })],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(r.outcome.object, { label: 'Alpha' });
  assert.equal(r.outcome.answer, undefined);
  assert.equal(at(r.log.generate, 1).finalOnly, true);
  assert.deepEqual(
    at(r.log.generate, 1).messages.at(-1),
    draft.responseMessages[0],
  );
});

const SUBMITTING = {
  tools: SUBMIT_TOOLS,
  terminal: { tool: 'submit' },
} as const;

test('AGT-28 AGT-105 the tool terminal completes on an ok submission; nothing more runs', async () => {
  const r = await run({
    ...SUBMITTING,
    admitted: { submissionAttempts: 1 },
    generate: [proposals([call('c1', 'submit', { text: 'p' })])],
    invoke: [ok({ proposal: 'p1' })],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(r.outcome.submitted, { proposal: 'p1' });
  assert.deepEqual(r.outcome.effects.applied, ['turn-1:e0']);
  assert.deepEqual(portCalls(r), [1, 1]);
  // A recoverable refusal of the submission is corrected in the same turn.
  const corrected = await run({
    ...SUBMITTING,
    admitted: { submissionAttempts: 1 },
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
    ...SUBMITTING,
    admitted: { submissionAttempts: 1 },
    generate: [draft, proposals([call('c1', 'submit')])],
    invoke: [ok({ proposal: 'p3' })],
  });
  assert.equal(forced.outcome.code, 'ok');
  assert.deepEqual(at(forced.log.generate, 1).exposure, ['submit']);
  assert.deepEqual(
    at(forced.log.generate, 1).messages.at(-1),
    draft.responseMessages[0],
  );
});

const oneSubmission = (
  generate: Script['generate'],
  invoke: Script['invoke'],
  admitted: Readonly<Record<string, unknown>> = {},
) =>
  run({
    ...SUBMITTING,
    admitted: { submissionAttempts: 1, maxCallsPerStep: 4, ...admitted },
    generate,
    invoke,
  });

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

test('AGT-15 AGT-107 a failed call keeps the submission from running and is named; results stay in proposal order', async () => {
  const r = await oneSubmission(
    [
      proposals([call('c1', 'submit'), read('c2')]),
      proposals([call('c3', 'submit')]),
    ],
    [{ kind: 'recoverable', code: 'not-found' }, ok({ proposal: 'p1' })],
  );
  assert.equal(r.outcome.code, 'ok');
  assert.equal(r.log.invoke.length, 2);
  assert.deepEqual(keys(r), ['turn-1:s1:c0']);
  const results = outputs(at(r.log.generate, 1)).map(errorValue);
  assert.equal(at(results, 0).code, 'submission-not-run');
  assert.match(at(results, 0).detail, /read_doc.*call 2.*not-found/);
  assert.equal(at(results, 1).code, 'not-found');
});

test('AGT-184 AGT-107 a call whose result is too large counts as done, so the submission of its batch runs', async () => {
  const r = await oneSubmission(
    [proposals([read('c1'), call('c2', 'submit')])],
    [ok({ blob: 'x'.repeat(5000) }), ok({ proposal: 'p1' })],
  );
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(r.outcome.submitted, { proposal: 'p1' });
});

test('AGT-28 AGT-17 an accepted submission finishes the work also when its output is too large, and the outcome holds the note', async () => {
  const r = await oneSubmission(
    [proposals([call('c1', 'submit')])],
    [ok({ blob: 'x'.repeat(5000) })],
  );
  assert.equal(r.outcome.code, 'ok');
  assert.equal(
    Reflect.get(Object(r.outcome.submitted), 'code'),
    'result-too-large',
  );
  assert.deepEqual(r.outcome.effects.applied, ['turn-1:e0']);
});

test('AGT-108 two submissions in one reply are both refused in words while the other calls run', async () => {
  const r = await oneSubmission(
    [
      proposals([call('c1', 'submit'), read('c2'), call('c3', 'submit')]),
      proposals([call('c4', 'submit')]),
    ],
    [ok({ text: 'a' }), ok({ proposal: 'p1' })],
  );
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(keys(r), ['turn-1:s1:c0', 'turn-1:s1:c2']);
  const results = outputs(at(r.log.generate, 1));
  assert.equal(errorValue(at(results, 0)).code, 'several-submissions');
  assert.match(errorValue(at(results, 2)).detail, /one submission/);
});

test('AGT-16 AGT-19 a stopping call leaves the later calls and the submission listed in order', async () => {
  const r = await oneSubmission(
    [proposals([call('c1', 'submit'), read('c2'), read('c3')])],
    [{ kind: 'denied', code: 'x', effect: 'none' }],
  );
  assert.equal(r.outcome.code, 'effect-denied');
  assert.deepEqual(keys(r), ['turn-1:s1:c0', 'turn-1:s1:c2']);
});

test('AGT-30 an answer of the wrong form ends with invalid-answer', async () => {
  const bare = { kind: 'answer', responseMessages: [] } as const;
  const cases: Setup[] = [
    { generate: [answer('')] },
    { generate: [answer('   ')] },
    { generate: [{ ...bare, text: 'a', object: { a: 1 } }] },
    { generate: [bare] },
    { generate: [objectAnswer({ a: 1 })] }, // object under the text terminal
    { terminal: 'object', generate: [objectAnswer({ a: 1 })] }, // object outside the final step
    {
      terminal: 'object',
      admitted: { maxSteps: 1 },
      generate: [answer('text in final step')],
    },
    {
      ...SUBMITTING,
      admitted: { maxSteps: 2, submissionAttempts: 1 },
      generate: [answer('draft'), answer('text in final step')],
    },
  ];
  for (const scenario of cases) {
    const r = await run(scenario);
    assert.equal(r.outcome.code, 'invalid-answer', JSON.stringify(scenario));
    assert.equal(r.outcome.answer, undefined);
    assert.equal(r.outcome.object, undefined);
  }
});

test('AGT-113 a final step carries the instructions followed by the instruction to finish', async () => {
  const r = await run({
    admitted: { maxSteps: 1 },
    generate: [answer('done')],
  });
  const only = at(r.log.generate, 0);
  assert.equal(only.finalOnly, true);
  assert.notEqual(only.instructions, 'You are a bounded research agent.');
  assert.ok(only.instructions.startsWith('You are a bounded research agent.'));
});

test('AGT-109 the time left is read from the clock port', async () => {
  const r = await run({ now: DEADLINE - 1000, generate: [answer('done')] });
  assert.equal(at(r.log.generate, 0).finalOnly, true);
});

test('AGT-8 AGT-31 AGT-33 a tool terminal has one final step per reserved submission, then ends with step-limit', async () => {
  const refused: ToolOutcome = { kind: 'recoverable', code: 'too-short' };
  const r = await run({
    ...SUBMITTING,
    admitted: { maxSteps: 4, maxToolAttempts: 3, submissionAttempts: 2 },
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
  const scripted = createScriptedPorts();
  scripted.control.cancel();
  const first = await new TurnService(scripted.ports).takeTurn(
    createDefinition(),
    createAdmitted(),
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

test('AGT-115 the deadline is checked before each step, each call and each answer', async () => {
  const past = await run({ now: DEADLINE });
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
  assert.deepEqual(keys(betweenCalls), ['turn-1:s1:c1']);
  const justInTime = await run({
    now: DEADLINE - 1,
    generate: [answer('done')],
  });
  assert.equal(justInTime.outcome.code, 'ok');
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

// ---- Invariants ----------------------------------------------------------------------------------

test('AGT-67 tool results and model text cannot add a tool, change the terminal or raise a limit', async () => {
  const r = await run({
    admitted: { maxSteps: 3 },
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
  const script = (): Setup => ({
    tools: EDIT_TOOLS,
    generate: [
      proposals([call('c1', 'read_record'), call('c2', 'edit_record')]),
      answer('done'),
    ],
    invoke: [ok(), ok()],
  });
  vi.spyOn(Date, 'now').mockImplementation(() => {
    throw new Error('wall clock read');
  });
  vi.spyOn(Math, 'random').mockImplementation(() => {
    throw new Error('randomness used');
  });
  const a = await run(script());
  const b = await run(script());
  assert.equal(a.outcome.code, 'ok');
  assert.deepEqual(a.outcome, b.outcome);
  assert.deepEqual(a.log, b.log);
});

test('AGT-12 a batch over the per-step limit runs nothing, names the limit and the turn goes on', async () => {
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
    JSON.stringify(at(r.log.generate, 1).messages.at(-1)),
    /too-many-calls.*at most 2 .*3/,
  );
});

test('AGT-81 a text answer under a tool terminal is reminded, within the textReminders limit', async () => {
  const r = await run({
    ...SUBMITTING,
    admitted: { submissionAttempts: 1, textReminders: 1 },
    generate: [
      answer('Thinking.'),
      answer('Still thinking.'),
      proposals([call('c1', 'submit', { text: 'p' })]),
    ],
    invoke: [ok({ proposal: 'p1' })],
  });
  assert.equal(r.outcome.code, 'ok');
  const second = at(r.log.generate, 1);
  assert.equal(at(r.log.generate, 0).finalOnly, false);
  assert.equal(second.finalOnly, false);
  assert.match(
    JSON.stringify(second.messages.at(-1)),
    /must call a tool.*submit/,
  );
  assert.equal(second.messages.at(-1)?.role, 'user');
  assert.equal(at(r.log.generate, 2).finalOnly, true);
});

/** Runs a turn whose consumer records each refused call, then throws. */
async function refusals(script: Script, setup: Setup = {}) {
  const told: [number, string, string][] = [];
  const scripted = createScriptedPorts(script);
  const outcome = await new TurnService({
    ...scripted.ports,
    callRefused: (refused) => {
      told.push([refused.ordinal, refused.toolName, refused.code]);
      throw new Error('consumer failure');
    },
  }).takeTurn(createDefinition(setup), createAdmitted(setup.admitted));
  return { told, outcome };
}

test('AGT-12 AGT-80 each call of an oversized batch is told to the port', async () => {
  const r = await refusals({
    generate: [
      proposals([read('c1'), read('c2'), read('c3')]),
      answer('Done.'),
    ],
  });
  assert.deepEqual(
    r.told,
    [0, 1, 2].map((ordinal) => [ordinal, 'read_doc', 'too-many-calls']),
  );
  assert.equal(r.outcome.code, 'ok');
});

test('AGT-80 AGT-9 AGT-11 each call of a batch with a wrong name is told to the port, and a used id is told to nobody', async () => {
  const r = await refusals({
    generate: [
      proposals([read('c1')]),
      proposals([read('c2'), call('c3', 'made_up')]),
      proposals([read('c1')]),
      answer('done'),
    ],
    invoke: [ok(), ok()],
  });
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(r.told, [
    [1, 'read_doc', 'tool-not-offered'],
    [2, 'made_up', 'tool-not-offered'],
  ]);
});

test('AGT-80 AGT-108 each call refused without being invoked is told to the port, whose throw changes nothing', async () => {
  const r = await refusals(
    {
      generate: [
        proposals([call('c1', 'submit'), call('c2', 'submit')]),
        proposals([call('c3', 'submit')]),
      ],
      invoke: [ok({ proposal: 'p1' })],
    },
    { ...SUBMITTING, admitted: { submissionAttempts: 1 } },
  );
  assert.equal(r.outcome.code, 'ok');
  assert.deepEqual(r.told, [
    [0, 'submit', 'several-submissions'],
    [1, 'submit', 'several-submissions'],
  ]);
});

test('AGT-80 a call over the attempt limit is told with the ordinal it would have had', async () => {
  const r = await refusals(
    {
      generate: [
        proposals([read('c1'), read('c2')]),
        proposals([read('c3'), read('c4')]),
        answer('done'),
      ],
      invoke: [ok(), ok()],
    },
    { admitted: { maxToolAttempts: 3 } },
  );
  assert.deepEqual(r.told, [
    [2, 'read_doc', 'tool-limit'],
    [3, 'read_doc', 'tool-limit'],
  ]);
});

test('AGT-80 AGT-107 a submission held back by a failed call is told with the ordinal of its place', async () => {
  const r = await refusals(
    {
      generate: [
        proposals([read('c1'), call('c2', 'submit')]),
        proposals([call('c3', 'submit')]),
      ],
      invoke: [{ kind: 'recoverable', code: 'not-found' }, ok()],
    },
    { ...SUBMITTING, admitted: { submissionAttempts: 1 } },
  );
  assert.deepEqual(r.told, [[1, 'submit', 'submission-not-run']]);
  assert.equal(r.outcome.code, 'ok');
});

test('AGT-155 a turn writes no prompt, answer or tool text to the console', async () => {
  const written = (
    ['debug', 'error', 'info', 'log', 'trace', 'warn'] as const
  ).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => undefined),
  );
  const failing = () => {
    throw new Error('secret provider text');
  };
  const thrown = { message: 'secret provider text' };
  await assert.rejects(
    run({
      generate: [proposals([read('c1', 'secret-input')])],
      invoke: [failing],
    }),
    thrown,
  );
  await assert.rejects(run({ generate: [failing] }), thrown);
  await refusals({
    generate: [
      proposals([read('c1'), read('c2'), read('c3')]),
      answer('secret answer'),
    ],
  });
  assert.equal(
    written.reduce((n, method) => n + method.mock.calls.length, 0),
    0,
  );
});
