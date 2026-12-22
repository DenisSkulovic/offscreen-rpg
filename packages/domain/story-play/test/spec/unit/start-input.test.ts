// Specification: what a start and the start offer carry (SP-11, SP-200).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  catalogueProfilesSchema,
  startInputSchema,
  startOfferSchema,
  storySummarySchema,
} from '../../../src/schemas/index.js';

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

it('SP-11 a prompt of 24,000 code units is accepted as it is, and one more is refused', () => {
  const prompt = `${'a'.repeat(23_998)}\u{1F600}`;
  assert.equal(startInputSchema.parse({ ...base, prompt }).prompt, prompt);
  assert.ok(
    !startInputSchema.safeParse({ ...base, prompt: 'a'.repeat(24_001) })
      .success,
  );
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

it('SP-222 a catalogue entry carries the profile’s instructions', () => {
  const entry = {
    profileId: '00000000-0000-4000-8000-000000000001',
    headRevisionId: '00000000-0000-4000-8000-000000000002',
    headRevision: 1,
    kind: 'builtin',
    builtinKey: null,
    name: 'Novelist',
    description: 'd',
    presentation: {},
  };
  const page = (item: object) =>
    catalogueProfilesSchema.safeParse({ default: null, items: [item] });
  assert.ok(page({ ...entry, instructions: 'Write.' }).success);
  assert.ok(!page(entry).success);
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

it('SP-200 the start offer is a maximum alone', () => {
  assert.deepEqual(startOfferSchema.parse({ maximum: '5' }), { maximum: '5' });
  assert.deepEqual(
    startOfferSchema.safeParse({ maximum: '5', blocked: 'writer_busy' })
      .success,
    false,
  );
  assert.throws(() => startOfferSchema.parse({ maximum: 5 }));
});

it('SP-97 a listed story may name its profile', () => {
  const summary = storySummarySchema.parse({
    storyId: 's',
    title: 't',
    state: 'playable',
    profileName: 'Novelist',
  });
  assert.equal(summary.profileName, 'Novelist');
});
