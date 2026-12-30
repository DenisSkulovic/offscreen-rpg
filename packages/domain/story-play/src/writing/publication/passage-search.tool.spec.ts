// Specification: `passage_search` searches the passages of its own story up to the step's base
// (SP-54, SP-405, SP-412).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { ToolScope } from '../../tools/story-tool.types.js';
import { PassageSearchTool } from './passage-search.tool.js';
import type { PassageSearchResult } from './passage-search.rules.js';

const scope: ToolScope = {
  attempt: {
    attemptId: 'attempt',
    storyId: 'story',
    stepId: 'step',
    base: 7,
    kind: 'continuation',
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

const answer: PassageSearchResult = {
  matches: [{ number: 2, title: 'Night', offset: 0, excerpt: 'A bell.' }],
  found: 1,
  next: 2,
  unread: [3],
};

async function search(input: object) {
  const asked: unknown[] = [];
  const [binding] = await new PassageSearchTool({
    searchPublished: (storyId, request) => {
      asked.push([storyId, request]);
      return Promise.resolve(answer);
    },
  }).bind(scope);
  assert.ok(binding);
  const { outcome } = await binding.invoke(input, {
    effectKey: 'turn:e0',
    signal: new AbortController().signal,
  });
  return { outcome, asked, binding };
}

it('SP-405 the words of the query are searched for below the passage being written, never later', async () => {
  const before = async (input: object) =>
    (await search({ query: 'The bell, the BELL', ...input })).asked;
  const upTo = (number: number) => [
    ['story', { words: ['the', 'bell'], before: number }],
  ];
  assert.deepEqual(await before({}), upTo(8));
  assert.deepEqual(await before({ before: 3 }), upTo(3));
  assert.deepEqual(await before({ before: 900 }), upTo(8));
  assert.deepEqual((await search({ query: 'bell' })).outcome, {
    kind: 'ok',
    output: answer,
  });
});

it.each([
  { name: 'without a word', query: '?!' },
  {
    name: 'of 33 different words',
    query: Array.from({ length: 33 }, (_, i) => `w${String(i)}`).join(' '),
  },
  { name: 'with NUL', query: 'a\0b' },
  { name: 'with half a character pair', query: 'a\ud800' },
])('SP-412 a query $name is refused with what to give', async ({ query }) => {
  const { outcome, asked } = await search({ query });
  assert.ok(outcome.kind === 'recoverable');
  assert.equal(outcome.code, 'invalid_query');
  assert.equal(
    outcome.detail,
    'Give one to 32 words, letters or digits, that stand in the passage.',
  );
  assert.deepEqual(asked, []);
});

it('SP-54 a setup, which has no passage, is offered no passage_search', async () => {
  const tool = new PassageSearchTool({
    searchPublished: () => Promise.resolve(answer),
  });
  const bound = await tool.bind({
    ...scope,
    attempt: { ...scope.attempt, kind: 'setup' },
  });
  assert.deepEqual(bound, []);
});

it('SP-412 a query of the greatest length is taken in any script', async () => {
  const { outcome, asked } = await search({ query: 'ж'.repeat(1000) });
  assert.equal(outcome.kind, 'success');
  assert.equal(asked.length, 1);
});
