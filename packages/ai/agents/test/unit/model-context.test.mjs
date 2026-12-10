// Specification tests of the model context: AGT-21 to AGT-25 and AGT-74 of REQUIREMENTS.md,
// through the public `./turn` entry only.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONTEXT_CAPS,
  assembleModelContext,
  runTurn,
} from '../../dist/turn/index.js';
import {
  USAGE,
  answer,
  call,
  createAdmitted,
  createDefinition,
  createScriptedPorts,
  ok,
  proposals,
} from '../fixtures/scripted-ports.mjs';

const read = (id, key = 'k') => call(id, 'read_doc', { key });
const bytes = (s) => new TextEncoder().encode(s).length;

async function run({ terminal, caps, generate, invoke = [] }) {
  const scripted = createScriptedPorts({ generate, invoke });
  const outcome = await runTurn(
    createDefinition({ terminal, caps }),
    createAdmitted(),
    scripted.ports,
  );
  return { outcome, ...scripted };
}

/** A proposal step whose response message is replaced by `content` (the calls stay as proposed). */
const proposalsWith = (calls, content) => ({
  ...proposals(calls),
  responseMessages: [{ role: 'assistant', content }],
});
const toolCallPart = (c, extra = {}) => ({
  type: 'tool-call',
  toolCallId: c.toolCallId,
  toolName: c.toolName,
  input: c.input,
  ...extra,
});

test('AGT-21 each step sees the instructions, one user message with mission and input, then everything accepted, in order', async () => {
  const s1 = proposals([read('c1')]);
  const s2 = proposals([read('c2')]);
  const r = await run({
    generate: [s1, s2, answer('done')],
    invoke: [ok({ n: 1 }), { kind: 'recoverable', code: 'missing' }],
  });
  assert.equal(r.outcome.code, 'ok');
  const [first, second, third] = r.log.generate.map((g) => g.messages);
  assert.equal(first.length, 1);
  assert.equal(first[0].role, 'user');
  assert.deepEqual(JSON.parse(first[0].content), {
    mission: 'Answer the question.',
    input: 'What do A and B say?',
  });
  assert.deepEqual(second.slice(0, 1), first);
  assert.deepEqual(second[1], s1.responseMessages[0]);
  assert.equal(second[2].role, 'tool');
  assert.equal(third.length, 5);
  assert.deepEqual(third.slice(0, 3), second);
  assert.deepEqual(third[3], s2.responseMessages[0]);
  assert.deepEqual(third[4].content[0].output, {
    type: 'error-json',
    value: { code: 'missing' },
  });
});

test('AGT-22 a response whose messages do not carry exactly the proposed calls ends with context-incompatible', async () => {
  const c1 = read('c1');
  const bad = [
    proposalsWith([c1], 'I will read.'), // no tool-call part
    proposalsWith([c1], [toolCallPart({ ...c1, toolCallId: 'other' })]),
    proposalsWith([c1], [toolCallPart({ ...c1, input: { key: 'changed' } })]),
    proposalsWith([c1], [toolCallPart(c1), toolCallPart(read('c9'))]),
    { ...proposals([c1]), responseMessages: [{ role: 'user', content: 'hi' }] },
    { ...proposals([c1]), responseMessages: [{ role: 'tool', content: [] }] },
    proposalsWith(
      [c1],
      [{ type: 'reasoning', text: 'hidden' }, toolCallPart(c1)],
    ),
    proposalsWith(
      [c1],
      [{ type: 'text', text: 'bad\ud800' }, toolCallPart(c1)],
    ),
    proposalsWith([c1], [toolCallPart(c1, { providerExecuted: true })]),
    { ...proposals([c1]), responseMessages: 'not a list' },
  ];
  for (const observation of bad) {
    const r = await run({ generate: [observation], invoke: [ok()] });
    assert.equal(
      r.outcome.code,
      'context-incompatible',
      JSON.stringify(observation.responseMessages),
    );
  }
  // Text beside the calls is allowed.
  const fine = await run({
    generate: [
      proposalsWith(
        [c1],
        [{ type: 'text', text: 'Reading.' }, toolCallPart(c1)],
      ),
      answer('done'),
    ],
    invoke: [ok()],
  });
  assert.equal(fine.outcome.code, 'ok');
});

test('AGT-22 a text answer that joins the context must be an assistant text message', async () => {
  const r = await run({
    terminal: 'object',
    generate: [
      {
        kind: 'answer',
        text: 'draft',
        responseMessages: [
          { role: 'assistant', content: [toolCallPart(read('c1'))] },
        ],
        usage: USAGE,
      },
    ],
  });
  assert.equal(r.outcome.code, 'context-incompatible');
});

test('AGT-23 only the empty OpenRouter reasoning marker is carried, unchanged; other provider state is refused', async () => {
  const c1 = read('c1');
  const marker = { openrouter: { reasoning_details: [] } };
  const withMarker = proposalsWith(
    [c1],
    [toolCallPart(c1, { providerOptions: marker })],
  );
  const kept = await run({
    generate: [withMarker, answer('done')],
    invoke: [ok()],
  });
  assert.equal(kept.outcome.code, 'ok');
  assert.deepEqual(
    kept.log.generate[1].messages[1],
    withMarker.responseMessages[0],
  );
  const refused = [
    {
      openrouter: {
        reasoning_details: [{ type: 'reasoning.text', text: 'x' }],
      },
    },
    { openrouter: { reasoning_details: [], extra: 1 } },
    { anthropic: { cacheControl: { type: 'ephemeral' } } },
    { ...marker, other: {} },
  ];
  for (const providerOptions of refused) {
    const r = await run({
      generate: [proposalsWith([c1], [toolCallPart(c1, { providerOptions })])],
      invoke: [ok()],
    });
    assert.equal(
      r.outcome.code,
      'context-incompatible',
      JSON.stringify(providerOptions),
    );
  }
  const onText = await run({
    generate: [
      proposalsWith(
        [c1],
        [
          { type: 'text', text: 'x', providerOptions: marker },
          toolCallPart(c1),
        ],
      ),
    ],
    invoke: [ok()],
  });
  assert.equal(onText.outcome.code, 'context-incompatible');
});

test('AGT-24 AGT-74 accepted messages that take the context over a cap end with context-limit', async () => {
  const big = await run({
    caps: { stepBytes: 2000 },
    generate: [proposals([read('c1')])],
    invoke: [ok({ text: 'x'.repeat(2000) })],
  });
  assert.equal(big.outcome.code, 'context-limit');
  let deep = { leaf: 1 };
  for (let i = 0; i < CONTEXT_CAPS.jsonDepth; i++) {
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

const initial = (over = {}) =>
  assembleModelContext({
    instructions: 'Follow the rules.',
    mission: 'Find it.',
    userInput: 'Where is it?',
    ...over,
  });

test('AGT-25 assembleModelContext returns the initial context or names the refusal', () => {
  const r = initial();
  assert.equal(r.ok, true);
  assert.equal(r.value.instructions, 'Follow the rules.');
  assert.equal(r.value.messages.length, 1);
  assert.deepEqual(JSON.parse(r.value.messages[0].content), {
    mission: 'Find it.',
    input: 'Where is it?',
  });
  assert.equal(initial({ instructions: '' }).code, 'invalid-input');
  assert.equal(initial({ mission: 7 }).code, 'invalid-input');
  assert.equal(initial({ instructions: 'bad\udc00' }).code, 'invalid-unicode');
  assert.equal(initial({ caps: { nope: 1 } }).code, 'caps-invalid');
  assert.equal(initial({ caps: { stepBytes: -1 } }).code, 'caps-invalid');
});

test('AGT-25 AGT-74 caps apply at their exact byte boundary, count UTF-8 and can only be lowered', () => {
  const cap = CONTEXT_CAPS.missionInputBytes;
  const mission = '世'.repeat(Math.floor(cap / 3) - 1);
  const room = cap - bytes(mission);
  assert.equal(initial({ mission, userInput: 'a'.repeat(room) }).ok, true);
  assert.equal(
    initial({ mission, userInput: 'a'.repeat(room + 1) }).code,
    'text-too-large',
  );
  const instructionsCap = CONTEXT_CAPS.instructionsBytes;
  assert.equal(
    initial({ instructions: 'é'.repeat(instructionsCap / 2) }).ok,
    true,
  );
  assert.equal(
    initial({ instructions: 'é'.repeat(instructionsCap / 2) + 'a' }).code,
    'text-too-large',
  );
  assert.equal(
    initial({
      mission: 'x'.repeat(cap + 1),
      caps: { missionInputBytes: cap * 2 },
    }).code,
    'text-too-large',
  );
  assert.equal(
    initial({ caps: { missionInputBytes: 5 } }).code,
    'text-too-large',
  );
});

test('AGT-25 the inputs are not mutated and the result does not alias them', () => {
  const input = Object.freeze({
    instructions: 'Follow the rules.',
    mission: 'Find it.',
    userInput: 'Where is it?',
    caps: Object.freeze({ stepBytes: 100_000 }),
  });
  const r = assembleModelContext(input);
  assert.equal(r.ok, true);
  r.value.messages.push({ role: 'user', content: 'more' });
  assert.equal(assembleModelContext(input).value.messages.length, 1);
});
