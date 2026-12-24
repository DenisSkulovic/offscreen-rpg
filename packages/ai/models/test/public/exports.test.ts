import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as api from '@offscreen/models/execution';
import { test } from 'vitest';

// Post-build check of the public surface through the package's own export map.

test('MOD-33 ./execution exposes exactly the declared runtime names', () => {
  assert.deepEqual(Object.keys(api).sort(), [
    'TransportRefused',
    'chargeOf',
    'createModelServices',
    'openRouterRouting',
    'quoteMicrousd',
  ]);
});

test('MOD-34 ./package.json exposes the package manifest', () => {
  const file = createRequire(import.meta.url).resolve(
    '@offscreen/models/package.json',
  );
  const manifest: unknown = JSON.parse(readFileSync(file, 'utf8'));
  assert.partialDeepStrictEqual(manifest, { name: '@offscreen/models' });
});
