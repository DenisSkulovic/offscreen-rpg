// Specification: `passage_read` reads a published passage of its own story, a page at a time
// (SP-54, SP-57).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { ToolScope } from '../../tools/story-tool.types.js';
import { PassageReadTool } from './passage-read.tool.js';
import type { PublishedPassage } from './published-passage.service.js';

const scope: ToolScope = {
  attempt: {
    attemptId: 'attempt',
    storyId: 'story',
    stepId: 'step',
    base: 8,
    kind: 'opening',
    mode: 'scripted',
    actorId: 'actor',
    operationId: 'operation',
    executionRef: 'run-1',
    startedAt: new Date(0),
    capMicrousd: 1,
  },
  signal: new AbortController().signal,
  own: { collectionId: 'library', edition: 0 },
  references: [],
  skillVersionIds: [],
  filesRead: new Map(),
  nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
  mode: 'scripted',
};

async function read(input: object, passage?: PublishedPassage) {
  const asked: unknown[] = [];
  const [binding] = await new PassageReadTool({
    readPublished: (storyId, number) => {
      asked.push([storyId, number]);
      return Promise.resolve(passage);
    },
  }).bind(scope);
  assert.ok(binding);
  const { outcome } = await binding.invoke(input, {
    effectKey: 'turn:e0',
    signal: new AbortController().signal,
  });
  return { outcome, asked };
}

it('SP-54 a passage of this story is read by its number, from the offset asked for, without an empty title', async () => {
  const { outcome, asked } = await read(
    { number: 2, offset: 4 },
    { number: 2, title: '', text: 'The tide turns.' },
  );
  assert.deepEqual(asked, [['story', 2]]);
  assert.deepEqual(outcome, {
    kind: 'ok',
    output: { number: 2, text: 'tide turns.' },
  });
  const titled = await read(
    { number: 1 },
    { number: 1, title: 'Night', text: 'Fog.' },
  );
  assert.deepEqual(titled.outcome, {
    kind: 'ok',
    output: { number: 1, title: 'Night', text: 'Fog.' },
  });
});

it('SP-54 a setup, which has no passage, is offered no passage_read', async () => {
  const tool = new PassageReadTool({
    readPublished: () => Promise.resolve(undefined),
  });
  const bound = await tool.bind({
    ...scope,
    attempt: { ...scope.attempt, kind: 'setup' },
  });
  assert.deepEqual(bound, []);
});

it('SP-405 a passage past the base of the step is not read', async () => {
  const later = await read(
    { number: 9 },
    { number: 9, title: '', text: 'Later.' },
  );
  assert.ok(later.outcome.kind === 'recoverable');
  assert.equal(later.outcome.code, 'not-found');
  assert.deepEqual(later.asked, []);
});

it('SP-285 a passage that is not there is refused with what to do', async () => {
  const { outcome } = await read({ number: 8 });
  assert.ok(outcome.kind === 'recoverable');
  assert.equal(outcome.code, 'not-found');
  assert.match(outcome.detail ?? '', /passage number/);
});

it('SP-232 a long passage is given a page at a time, never with half a character', async () => {
  const text = `a${'\u{1F600}'.repeat(5000)}`;
  const passage = { number: 1, title: '', text };
  const first = await read({ number: 1 }, passage);
  assert.deepEqual(first.outcome, {
    kind: 'ok',
    output: { number: 1, text: text.slice(0, 9999), next: 9999 },
  });
  const rest = await read({ number: 1, offset: 9999 }, passage);
  assert.deepEqual(rest.outcome, {
    kind: 'ok',
    output: { number: 1, text: text.slice(9999) },
  });
});
