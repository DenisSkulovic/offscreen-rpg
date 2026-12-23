// Specification: what a start and the start offer carry (SP-11, SP-200).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { startInputSchema } from './shapes.schema.js';

const base = {
  clientKey: 'k',
  mode: 'live',
  maximum: '1000',
};

it('SP-11 a prompt start names a profile revision', () => {
  const parsed = startInputSchema.parse({
    ...base,
    prompt: 'A lamp',
    profile: { id: '00000000-0000-4000-8000-000000000001', revision: 2 },
  });
  assert.equal(parsed.prompt, 'A lamp');
});

it('SP-11 SP-191 a prompt of 24,000 code units is accepted as it is, and one more is refused', () => {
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

it('SP-11 a storyteller prompt that is blank, beyond its bound or names no profile is refused', () => {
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
