import { readFileSync } from 'node:fs';

import * as root from '@offscreen/entitlements';
import { expect, test } from 'vitest';

const ANY_ENTRY: unknown = expect.anything();

test('ENT-19 the package offers one entry, which exports the catalog and the function that creates its services', () => {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  );

  expect(manifest).toHaveProperty('exports', { '.': ANY_ENTRY });
  expect(Object.keys(root).sort()).toStrictEqual([
    'FEATURES',
    'createEntitlementServices',
  ]);
});

test('ENT-38 the catalog holds no feature', () => {
  expect(root.FEATURES).toStrictEqual([]);
});

test('ENT-31 the services are exactly the features', () => {
  expect(Object.keys(root.createEntitlementServices())).toStrictEqual([
    'features',
  ]);
});
