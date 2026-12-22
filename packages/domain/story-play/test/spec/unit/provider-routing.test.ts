// Specification: what the composition of the apps' settings decides: provider prices are capped on
// live routes only (SP-206), and the host's change stream and end reports are used (SP-148, SP-224).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  composeStoryPlayConfig,
  providerRouting,
} from '../../../src/compose.js';
import { createChangeHub } from '../../../src/inspection/change-hub.js';
import type { WriterRoute } from '../../../src/schemas/writer-routes.js';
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

it('SP-148 SP-224 the change stream and the end reports the host gives are used, and none is made up for a host that gives none', () => {
  const host = {
    db: scriptedDatabase().db,
    routes,
    deployment: 'development',
    startAttempt: () => Promise.resolve(),
    notify: () => undefined,
  } as const;
  const changes = createChangeHub();
  const attemptEnded = () => Promise.resolve();
  const given = composeStoryPlayConfig({ ...host, changes, attemptEnded });
  assert.equal(given.changes, changes);
  assert.equal(given.attemptEnded, attemptEnded);
  const bare = composeStoryPlayConfig(host);
  assert.ok(!('changes' in bare) && !('attemptEnded' in bare));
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
