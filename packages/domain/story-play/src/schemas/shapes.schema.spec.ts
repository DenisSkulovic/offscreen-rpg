// Specification: what a start and the other commands carry (SP-11, SP-31).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  beginStoryInputSchema,
  chooseInputSchema,
  requestOfferedIllustrationInputSchema,
  requestSetupInputSchema,
  retryInputSchema,
  startInputSchema,
} from './shapes.schema.js';

const base = {
  clientKey: 'k',
  mode: 'live',
};

it('SP-11 a prompt start names a profile revision', () => {
  const parsed = startInputSchema.parse({
    ...base,
    prompt: 'A lamp',
    profile: { id: '00000000-0000-4000-8000-000000000001', revision: 2 },
  });
  assert.equal(parsed.prompt, 'A lamp');
});

it('SP-11 SP-17 a prompt of 24,000 code units is accepted as it is, and one more is refused', () => {
  const prompt = `${'a'.repeat(23_998)}\u{1F600}`;
  assert.equal(startInputSchema.parse({ ...base, prompt }).prompt, prompt);
  for (const long of ['a'.repeat(24_001), `${'a'.repeat(23_999)}\u{1F600}`]) {
    assert.ok(!startInputSchema.safeParse({ ...base, prompt: long }).success);
  }
});

const profile = { id: '00000000-0000-4000-8000-000000000001', revision: 2 };

it('SP-11 a start may replace the named profile’s instructions with a storyteller prompt, kept exactly', () => {
  const storytellerPrompt = '  Speak like a pirate.\n';
  const parsed = startInputSchema.parse({
    ...base,
    prompt: 'A lamp',
    profile,
    storytellerPrompt,
  });
  assert.equal(parsed.storytellerPrompt, storytellerPrompt);
});

it('SP-268 a storyteller prompt that is blank, beyond its bound or names no profile is refused', () => {
  const start = { ...base, prompt: 'A lamp', profile };
  for (const storytellerPrompt of ['', '  \n ', '\u20ac'.repeat(2731)]) {
    assert.ok(
      !startInputSchema.safeParse({ ...start, storytellerPrompt }).success,
    );
  }
  const named = { ...start, storytellerPrompt: '\u20ac'.repeat(2730) };
  assert.ok(startInputSchema.safeParse(named).success);
  const { profile: _, ...unnamed } = named;
  assert.ok(!startInputSchema.safeParse(unnamed).success);
});

it('SP-11 a start carries no creative settings, and no prepared source', () => {
  assert.throws(() =>
    startInputSchema.parse({
      ...base,
      prompt: 'A lamp',
      customization: { overrides: {} },
    }),
  );
  assert.throws(() =>
    startInputSchema.parse({
      ...base,
      source: { kind: 'prepared', pin: '{}' },
    }),
  );
});

it('SP-11 a start that names a revision the database cannot hold is not well formed', () => {
  const start = { ...base, prompt: 'A lamp' };
  const named = (revision: number) =>
    startInputSchema.safeParse({
      ...start,
      profile: { ...profile, revision },
    }).success;
  assert.equal(named(2_147_483_647), true);
  assert.equal(named(2_147_483_648), false);
});

it('SP-31 no command names an amount', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  for (const [schema, command] of [
    [startInputSchema, { ...base, prompt: 'A lamp' }],
    [chooseInputSchema, { storyId: id, passage: 1, option: 0 }],
    [retryInputSchema, { storyId: id, attemptId: id }],
    [requestSetupInputSchema, { storyId: id, stepId: id, revision: 1 }],
    [beginStoryInputSchema, { storyId: id, setup: 1, revision: 1 }],
    [
      requestOfferedIllustrationInputSchema,
      { storyId: id, passage: 1, offer: 1, lastAttempt: null },
    ],
  ] as const) {
    assert.deepEqual(schema.parse(command), command);
    assert.ok(!schema.safeParse({ ...command, maximum: '1' }).success);
  }
});
