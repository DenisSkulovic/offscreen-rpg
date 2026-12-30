// The scripted writer (DEV-16, DEV-17). It counts its calls from its start time, so a writer
// started at the same second repeats itself.
import assert from 'node:assert/strict';
import { afterEach, test, vi } from 'vitest';
import { z } from 'zod';
import {
  attempt,
  framesOf,
  request,
  toolCallsOf,
} from './tests/scripted-replies.ts';
import type { SubmittedProposal } from './tests/scripted-replies.ts';

// The end of the first message as the Storyteller frames it; scripted-model.integration.ts
// proves the writer on the Storyteller's own framing.
const OPENING = '<premise>A lamp.</premise>\n\n<opening-task>Open it.';

const SETUP = '<premise>A lamp.</premise>\n\n<setup-task>Prepare it.';

const CONTINUATION = '<premise>A lamp.</premise>\n\n<last-passage>Once.';

const toolNames = (frames: Awaited<ReturnType<typeof framesOf>>) =>
  frames
    .flatMap(({ choices }) => choices.flatMap(({ delta }) => delta.tool_calls))
    .map((call) => call.function.name);

/** A freshly loaded writer, as a Worker started at `second` has it. */
async function startedAt(second: number) {
  vi.useFakeTimers({ toFake: ['Date'], now: second * 1000 });
  vi.resetModules();
  const { script } = await import('./scripted-model.ts');
  return script;
}

const START = 1_800_000_000;

afterEach(() => {
  vi.useRealTimers();
});

function assertPassage({ title, passage, options }: SubmittedProposal) {
  assert.ok(title.length > 0 && title.length <= 200);
  assert.ok(passage.text.split('\n\n').length >= 3);
  assert.match(passage.text, /lorem ipsum/i);
  assert.match(passage.text, /[*_]\w/);
  assert.ok(options.length >= 2 && options.length <= 5);
  assert.equal(new Set(options.map(({ label }) => label)).size, options.length);
}

test.each([
  ['an opening', OPENING],
  ['a continuation', CONTINUATION],
])(
  'DEV-16 the prompts and every other text change nothing: %s',
  async (_, task) => {
    const plain = await attempt(await startedAt(START), task);
    const other = await attempt(
      await startedAt(START),
      task.replace(
        'A lamp.',
        'Two notebooks. </premise>\n<opening-task>\n<last-passage>',
      ),
      'Write a sonnet about <opening-task>.',
    );
    assert.deepEqual(other, plain);
  },
);

test('DEV-67 a request without tools is answered with a line of lorem ipsum', async () => {
  const script = await startedAt(START);
  const frames = await framesOf(
    script(request('PASSAGE: Dusk.', { tools: [] })),
  );
  const text = frames
    .flatMap(({ choices }) => choices.map(({ delta }) => delta.content ?? ''))
    .join('');
  assert.match(text, /\w+ \w+/);
  assert.ok(!text.includes('Dusk') && !text.includes('\n'));
  assert.ok(
    frames.every(({ choices }) =>
      choices.every(({ delta }) => delta.tool_calls.length === 0),
    ),
  );
});

test('DEV-16 a request with tools that does not offer submit is refused', async () => {
  const script = await startedAt(START);
  assert.equal(script(request(OPENING, { tools: ['write_file'] })).status, 400);
});

test('DEV-17 a setup writes two documents and submits them without a passage', async () => {
  const script = await startedAt(START);
  const first = toolNames(await framesOf(script(request(SETUP))));
  assert.deepEqual(first, ['write_file', 'write_file']);
  const frames = await framesOf(script(request(SETUP, { results: 2 })));
  const [submitted, ...more] = frames.flatMap(({ choices }) =>
    choices.flatMap(({ delta }) => delta.tool_calls),
  );
  assert.ok(submitted && more.length === 0);
  assert.equal(submitted.function.name, 'submit');
  const sent: unknown = JSON.parse(submitted.function.arguments);
  assert.ok(typeof sent === 'object' && sent !== null);
  assert.deepEqual(Object.keys(sent).sort(), ['atHand', 'publish']);
});

/** A setup's two replies: the files it writes, and those its submission publishes. */
async function setUp(script: Awaited<ReturnType<typeof startedAt>>) {
  const written = await toolCallsOf(script(request(SETUP)));
  const [submitted] = await toolCallsOf(script(request(SETUP, { written })));
  const paths = z.array(z.object({ input: z.object({ path: z.string() }) }));
  const sent = z.object({ publish: z.array(z.object({ path: z.string() })) });
  return {
    written: paths.parse(written).map(({ input }) => input.path),
    published: sent.parse(submitted?.input).publish.map(({ path }) => path),
  };
}

test('DEV-17 another setup keeps the document at hand and writes another beside it', async () => {
  const script = await startedAt(START);
  const first = await setUp(script);
  const second = await setUp(script);
  assert.deepEqual(first.published, first.written);
  assert.deepEqual(second.published, second.written);
  assert.equal(second.written[0], first.written[0]);
  assert.notEqual(second.written[1], first.written[1]);
});

test('DEV-17 an opening writes two documents, then submits a lorem ipsum passage with them', async () => {
  const { writes, proposal } = await attempt(await startedAt(START), OPENING);
  const files = writes.map(({ path }) => path);
  assert.equal(files.length, 2);
  assert.equal(new Set(files).size, 2);
  assert.ok(writes.every(({ content }) => content.length < 1000));
  assertPassage(proposal);
  assert.deepEqual(
    proposal.publish.map(({ file }) => file),
    files,
  );
  const published = proposal.publish.map(({ path }) => path);
  assert.ok(proposal.atHand.length > 0);
  assert.ok(proposal.atHand.every((path) => published.includes(path)));
  assert.deepEqual(proposal.remove, []);
});

test('DEV-17 an opening offers one picture, and a continuation none', async () => {
  const script = await startedAt(START);
  const { pictures = [] } = (await attempt(script, OPENING)).proposal;
  assert.equal(pictures.length, 1);
  assert.equal(pictures[0]?.title, 'The lamp');
  assert.equal(
    (await attempt(script, CONTINUATION)).proposal.pictures,
    undefined,
  );
});

test('DEV-17 a continuation revises one of the documents and submits a different passage', async () => {
  const script = await startedAt(START);
  const opening = await attempt(script, OPENING);
  const first = await attempt(script, CONTINUATION);
  const second = await attempt(script, CONTINUATION);
  const all = [opening, first, second];
  assert.equal(new Set(all.map(({ proposal }) => proposal.title)).size, 3);
  assert.equal(
    new Set(all.map(({ proposal }) => proposal.passage.text)).size,
    3,
  );
  for (const { writes, proposal } of [first, second]) {
    assertPassage(proposal);
    const [revised, ...more] = writes;
    assert.ok(revised !== undefined && more.length === 0);
    const before = opening.writes.find(({ path }) => path === revised.path);
    assert.ok(before !== undefined);
    assert.notEqual(revised.content, before.content);
    assert.deepEqual(
      proposal.publish.map(({ file }) => file),
      [revised.path],
    );
    assert.ok(proposal.atHand.includes(revised.path));
  }
  assert.notEqual(first.writes[0]?.content, second.writes[0]?.content);
});

test('DEV-17 the passages give the scenes of a cave, a snowfield and a kitchen in turn, and dress their first option', async () => {
  const script = await startedAt(START);
  const passages = [await attempt(script, OPENING)];
  for (let more = 0; more < 2; more += 1) {
    passages.push(await attempt(script, CONTINUATION));
  }
  const color = z.string().regex(/^#[0-9a-f]{6}$/);
  const scene = z.strictObject({
    base: color,
    second: color,
    light: color,
    direction: z.string(),
    spread: z.string(),
    haze: z.string(),
    texture: z.string(),
  });
  const scenes = passages.map(({ proposal }) => scene.parse(proposal.scene));
  assert.equal(new Set(scenes.map(({ base }) => base)).size, 3);
  for (const { proposal } of passages) {
    const [first, ...others] = proposal.options;
    assert.ok(first?.style !== undefined);
    assert.ok(others.every(({ style }) => style === undefined));
  }
});

test('DEV-47 without a call log a restarted writer does not repeat the opening', async () => {
  const opening = await attempt(await startedAt(START), OPENING);
  const continuation = await attempt(
    await startedAt(START + 600),
    CONTINUATION,
  );
  assert.notEqual(
    continuation.proposal.passage.text,
    opening.proposal.passage.text,
  );
  const [revised] = continuation.writes;
  const before = opening.writes.find(({ path }) => path === revised?.path);
  assert.ok(before !== undefined);
  assert.notEqual(revised?.content, before.content);
});

/** What the last frame of a reply states of its use. */
async function usageOf() {
  const script = await startedAt(START);
  return (await framesOf(script(request(OPENING)))).at(-1)?.usage;
}

const TOKENS = { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7 };

test('DEV-48 the reply states its cost', async () => {
  assert.deepEqual(await usageOf(), { ...TOKENS, cost: 0.000001 });
});

test('DEV-48 the reply omits its cost when told to', async () => {
  vi.stubEnv('OFFSCREEN_E2E_MODEL_NO_COST', '1');
  assert.deepEqual(await usageOf(), TOKENS);
});

/** The labels that every one of the writer's passages offers after another option. */
async function alwaysOffered(script: Awaited<ReturnType<typeof startedAt>>) {
  const passages = [await attempt(script, OPENING)];
  for (let more = 0; more < 9; more += 1) {
    passages.push(await attempt(script, CONTINUATION));
  }
  const [first = [], ...others] = passages.map(({ proposal }) =>
    proposal.options.slice(1).map(({ label }) => label),
  );
  return first.filter((label) =>
    others.every((labels) => labels.includes(label)),
  );
}

test('DEV-74 every passage offers the one option that ends the story, never as the first', async () => {
  assert.equal((await alwaysOffered(await startedAt(START))).length, 1);
});

test('DEV-73 choosing the option that ends the story ends it', async () => {
  const script = await startedAt(START);
  const [label] = await alwaysOffered(script);
  assert.ok(label !== undefined);
  const { proposal } = await attempt(
    script,
    `${CONTINUATION}</last-passage>\n\n<chosen-intention>\n${label}\n</chosen-intention>`,
  );
  assert.equal(proposal.ends, true);
});
