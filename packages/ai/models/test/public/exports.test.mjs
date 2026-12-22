import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// Post-build check of the public surface through the package's own export map.

test('MOD-33 ./execution exposes exactly the declared runtime names', async () => {
  const api = await import('@offscreen/models/execution');
  assert.deepEqual(Object.keys(api).sort(), [
    'TransportRefused',
    'chargeOf',
    'createLiveExchangeReceipt',
    'createPreviewHandoff',
    'createStepInvoker',
    'createTransport',
    'lookupOpenRouterGeneration',
    'openRouterRouting',
    'quoteMicrousd',
    'runtimeObservationAuthentic',
    'stepOperation',
    'usdDecimalLexemesEqual',
  ]);
});

test('MOD-34 ./package.json exposes the package manifest', () => {
  const manifest = createRequire(import.meta.url)(
    '@offscreen/models/package.json',
  );
  assert.equal(manifest.name, '@offscreen/models');
});
