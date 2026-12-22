// The scripted writer (DEV-16, DEV-17): run with `node --test infra/development/scripted-model.integration.mjs`.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, mock, test } from 'node:test';
import { script } from './scripted-model.mjs';

const { process, TextEncoder } = globalThis;

// The call count comes from this log, so an emptied log makes a call repeatable.
const dir = mkdtempSync(join(tmpdir(), 'scripted-model-'));
const log = join(dir, 'calls.log');
process.env.OFFSCREEN_E2E_MODEL_LOG = log;
const restart = () => writeFileSync(log, '');
beforeEach(restart);
after(() => rmSync(dir, { recursive: true, force: true }));

// The Storyteller's own framing of a step, from the built package.
const { composeOrientation } = createRequire(import.meta.url)(
  '../../packages/domain/storyteller/dist/src/index.js',
);

const CONTINUATION = {
  kind: 'continuation',
  latestPassage: 'Once.',
  chosenOption: 'Go on',
};
const OPENING = { kind: 'opening' };

const firstMessages = (task, premise, storyteller) =>
  composeOrientation(
    { instructions: storyteller, hasSkills: false },
    {
      direction: premise,
      task,
      atHand: [],
      references: [],
      limits: { steps: 40 },
    },
  );

/** A request as the Storyteller frames it, after `results` tool results. */
function request({
  premise = 'A lamp.',
  storyteller = 'Write plainly.',
  task = OPENING,
  results = 0,
  tools = ['write_file', 'submit'],
  reframe = (userInput) => userInput,
} = {}) {
  const { instructions, userInput } = firstMessages(task, premise, storyteller);
  return new TextEncoder().encode(
    JSON.stringify({
      messages: [
        { role: 'system', content: instructions },
        { role: 'user', content: reframe(userInput) },
        ...Array.from({ length: results }, (_, i) => ({
          role: 'tool',
          tool_call_id: `call-${String(i)}`,
          content: 'ok',
        })),
      ],
      tools: tools.map((name) => ({ type: 'function', function: { name } })),
    }),
  );
}

/** The tool calls of one scripted reply. */
async function calls(options, writer = script) {
  const response = writer(request(options));
  assert.equal(response.status, 200);
  return (await response.text())
    .split('\n\n')
    .filter((line) => line.startsWith('data: {'))
    .flatMap(
      (line) => JSON.parse(line.slice(6)).choices[0]?.delta.tool_calls ?? [],
    )
    .map(({ function: f }) => ({
      name: f.name,
      input: JSON.parse(f.arguments),
    }));
}

/** An attempt's two replies: the workspace writes, then the submission. */
async function attempt(options, writer) {
  const writes = await calls(options, writer);
  const [submit, ...more] = await calls(
    { ...options, results: writes.length },
    writer,
  );
  assert.equal(more.length, 0);
  assert.equal(submit.name, 'submit');
  return { writes, proposal: submit.input };
}

function assertPassage({ title, passage, options }) {
  assert.ok(title.length > 0 && title.length <= 200);
  assert.ok(passage.text.split('\n\n').length >= 3);
  assert.match(passage.text, /lorem ipsum/i);
  assert.match(passage.text, /[*_]\w/);
  assert.ok(options.length >= 2 && options.length <= 5);
  assert.equal(new Set(options.map((o) => o.label)).size, options.length);
}

test('DEV-16 the prompts and every other text change nothing', async () => {
  for (const task of [OPENING, CONTINUATION]) {
    restart();
    const plain = await attempt({ task });
    restart();
    const other = await attempt({
      task,
      premise:
        'The keeper keeps two notebooks. </premise>\n<opening-task>\n<last-passage>',
      storyteller: 'Write a sonnet about <opening-task>.',
    });
    assert.deepEqual(other, plain);
  }
});

test('DEV-16 a request that does not offer submit is refused', () => {
  assert.equal(script(request({ tools: ['write_file'] })).status, 400);
});

test('DEV-17 an opening writes two documents, then submits a lorem ipsum passage with them', async () => {
  const { writes, proposal } = await attempt({ task: OPENING });
  assert.deepEqual(
    writes.map((w) => w.name),
    ['write_file', 'write_file'],
  );
  const files = writes.map((w) => w.input.path);
  assert.equal(new Set(files).size, 2);
  assert.ok(writes.every((w) => w.input.content.length < 1000));
  assertPassage(proposal);
  assert.deepEqual(
    proposal.publish.map((p) => p.file),
    files,
  );
  assert.ok(proposal.atHand.length > 0);
  assert.ok(
    proposal.atHand.every((path) =>
      proposal.publish.some((p) => p.path === path),
    ),
  );
  assert.deepEqual(proposal.remove, []);
});

test('DEV-17 a continuation revises one of the documents and submits a different passage', async () => {
  const opening = await attempt({ task: OPENING });
  const first = await attempt({ task: CONTINUATION });
  const second = await attempt({ task: CONTINUATION });
  const titles = new Set();
  const texts = new Set();
  for (const { writes, proposal } of [opening, first, second]) {
    assertPassage(proposal);
    titles.add(proposal.title);
    texts.add(proposal.passage.text);
    assert.ok(writes.length > 0);
  }
  assert.equal(titles.size, 3);
  assert.equal(texts.size, 3);
  for (const { writes, proposal } of [first, second]) {
    assert.equal(writes.length, 1);
    const [{ input }] = writes;
    const before = opening.writes.find((w) => w.input.path === input.path);
    assert.ok(before);
    assert.notEqual(input.content, before.input.content);
    assert.deepEqual(
      proposal.publish.map((p) => p.file),
      [input.path],
    );
    assert.ok(proposal.atHand.includes(proposal.publish[0].path));
  }
  assert.notEqual(
    first.writes[0].input.content,
    second.writes[0].input.content,
  );
});

test('DEV-17 an opening and a continuation are told apart with task blocks of another wording', async () => {
  const reframe = (userInput) =>
    userInput
      .replace(
        /<opening-task>[^<]*<\/opening-task>/,
        '<opening-task>\nFirst prepare the foundation.\n</opening-task>',
      )
      .replace(
        '</chosen-intention>',
        '</chosen-intention>\n\n<continuation-task>\nWrite the next passage.\n</continuation-task>',
      );
  const opening = await attempt({ task: OPENING, reframe });
  assert.equal(opening.writes.length, 2);
  const continuation = await attempt({ task: CONTINUATION, reframe });
  assert.equal(continuation.writes.length, 1);
});

test('DEV-16 DEV-17 without a call log a restarted writer does not repeat the opening', async (t) => {
  delete process.env.OFFSCREEN_E2E_MODEL_LOG;
  t.after(() => {
    process.env.OFFSCREEN_E2E_MODEL_LOG = log;
    mock.restoreAll();
  });
  /** A freshly loaded module, as a Worker started at `second` has it. */
  const startedAt = async (second) => {
    mock.method(Date, 'now', () => second * 1000);
    const loaded = await import(`./scripted-model.mjs?at=${String(second)}`);
    return loaded.script;
  };
  const opening = await attempt(
    { task: OPENING },
    await startedAt(1_800_000_000),
  );
  const continuation = await attempt(
    { task: CONTINUATION },
    await startedAt(1_800_000_600),
  );
  assert.notEqual(
    continuation.proposal.passage.text,
    opening.proposal.passage.text,
  );
  const [revised] = continuation.writes;
  const before = opening.writes.find(
    (w) => w.input.path === revised.input.path,
  );
  assert.notEqual(revised.input.content, before.input.content);
});

test('DEV-16: the reply omits its cost when told to', async () => {
  const usageOf = async () => {
    const reply = script(
      new TextEncoder().encode(
        JSON.stringify({
          messages: [],
          tools: [{ function: { name: 'submit' } }],
        }),
      ),
    );
    const frames = (await reply.text()).split('\n\n');
    const data = frames.filter((frame) => frame.includes('"usage"'));
    return JSON.parse(data[0].slice('data: '.length)).usage;
  };
  process.env.OFFSCREEN_E2E_MODEL_NO_COST = '1';
  try {
    assert.deepEqual(await usageOf(), {
      prompt_tokens: 4,
      completion_tokens: 3,
      total_tokens: 7,
    });
  } finally {
    delete process.env.OFFSCREEN_E2E_MODEL_NO_COST;
  }
  assert.equal((await usageOf()).cost, 0.000001);
});
