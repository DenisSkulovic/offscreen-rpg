// Specification: what a start and the start offer carry (SP-11, SP-200).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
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

it('SP-200 the start offer is a maximum and an optional reason', () => {
  assert.deepEqual(startOfferSchema.parse({ maximum: '5' }), { maximum: '5' });
  assert.deepEqual(
    startOfferSchema.parse({ maximum: '5', blocked: 'writer_busy' }),
    { maximum: '5', blocked: 'writer_busy' },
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
