import * as api from '@offscreen/temporal-payloads';
import { expect, test } from 'vitest';

// Post-build check of the public surface through the package's own export map.

test('TP-24 the root exposes exactly the four runtime names', () => {
  expect(Object.keys(api).sort()).toStrictEqual([
    'KeyRing',
    'createDataConverter',
    'failureConverterPath',
    'readKeyRing',
  ]);
});
