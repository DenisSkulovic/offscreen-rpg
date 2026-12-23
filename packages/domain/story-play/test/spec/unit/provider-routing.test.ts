// Specification: what the composition of the apps' settings decides: provider prices are capped on
// live routes only (SP-206), and the host's change stream and end reports are used (SP-148, SP-224).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { composeStoryPlayConfig } from '../../../src/story-play-config.module.js';
import { providerRouting } from '../../../src/writing/turn/model-step/writer-model.rules.js';
import type { WriterRoute } from '../../../src/schemas/writer-routes.schema.js';
import { routes } from './illustration-config.js';

const route: WriterRoute = {
  supplier: 'openrouter',
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  endpoint: 'https://example.invalid',
  unitPrices: {
    inputMicrousdPerMillionTokens: '1000000',
    outputMicrousdPerMillionTokens: '2000000',
  },
  maxOutputTokensPerStep: 1000,
  capMicrousd: { opening: '1000000', continuation: '1000000' },
};

it('SP-206: a live route carries max_price and a scripted route has none', () => {
  assert.ok('max_price' in providerRouting(route, 'live'));
  assert.ok(!('max_price' in providerRouting(route, 'scripted')));
});

it('SP-181 SP-224 the preview and end reports the host gives are used, and none is made up', () => {
  const host = {
    db: scriptedDatabase().db,
    routes,
    deployment: 'development',
    startAttempt: () => Promise.resolve(),
    notify: () => undefined,
  } as const;
  const preview = () => Promise.resolve();
  const attemptEnded = () => Promise.resolve();
  const given = composeStoryPlayConfig({ ...host, preview, attemptEnded });
  assert.equal(given.preview, preview);
  assert.equal(given.attemptEnded, attemptEnded);
  const bare = composeStoryPlayConfig(host);
  assert.ok(!('preview' in bare) && !('attemptEnded' in bare));
});

it('SP-110 deadlines are judged by the present time unless the host gives a clock', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000 });
  const { clock } = composeStoryPlayConfig({
    db: scriptedDatabase().db,
    routes,
    deployment: 'development',
    startAttempt: () => Promise.resolve(),
    notify: () => undefined,
  });
  t.mock.timers.setTime(5_000);
  assert.equal(clock().getTime(), 5_000);
});
