import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  passagePageSchema,
  startStateSchema,
  storyPageSchema,
  storyViewSchema,
} from '../../src/renewal/schemas/index.js';

const passage = {
  number: 1,
  text: 'Once.',
  content: 'present',
  options: [{ label: 'Go' }],
  provenance: 'storyteller',
  profile: null,
  settings: {},
  edition: 0,
  publishedAt: '2026-01-01T00:00:00.000Z',
};
const view = {
  storyId: 's',
  title: 'T',
  mode: 'live',
  passage,
  continuation: null,
  next: {
    maximum: '100',
    blocked: { code: 'daily_steps_used_up', until: 'x' },
  },
};

test('SP-150 the story view accepts the read shape and rejects an extra field at every level', () => {
  assert.equal(storyViewSchema.safeParse(view).success, true);
  assert.equal(storyViewSchema.safeParse({ ...view, extra: 1 }).success, false);
  assert.equal(
    storyViewSchema.safeParse({ ...view, passage: { ...passage, extra: 1 } })
      .success,
    false,
  );
  assert.equal(
    storyViewSchema.safeParse({ ...view, next: { maximum: '1.5' } }).success,
    false,
  );
});

test('SP-94 a listed passage carries its options', () => {
  const item = {
    number: 2,
    preview: 'Once',
    options: [{ label: 'Go', risk: 'high' }],
    publishedAt: 'x',
  };
  assert.equal(passagePageSchema.safeParse({ items: [item] }).success, true);
  const { options: _options, ...bare } = item;
  assert.equal(passagePageSchema.safeParse({ items: [bare] }).success, false);
});

test('SP-97 and SP-18 the story list and the start state parse', () => {
  assert.equal(
    storyPageSchema.safeParse({
      items: [
        {
          storyId: 's',
          title: 'T',
          state: 'opening_failed',
          retry: { attemptId: 'a', maximum: '5' },
        },
      ],
      next: 'c',
    }).success,
    true,
  );
  assert.equal(
    startStateSchema.safeParse({ state: 'not_found' }).success,
    true,
  );
  assert.equal(
    startStateSchema.safeParse({ state: 'playable', storyId: 's' }).success,
    true,
  );
  assert.equal(
    startStateSchema.safeParse({ state: 'playable' }).success,
    false,
  );
});
