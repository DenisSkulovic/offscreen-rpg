import { expect, test } from 'vitest';
import { EXCHANGE, STREAM_CAPS } from './models.module.js';

test('MOD-29 MOD-149 the limits of size of every model are those of the package', () => {
  expect({ EXCHANGE, STREAM_CAPS }).toStrictEqual({
    EXCHANGE: { maxRequestBytes: 2_097_152, maxResponseBytes: 8_388_608 },
    STREAM_CAPS: {
      events: 200_000,
      textUnits: 1_048_576,
      metadataBytes: 2_097_152,
      rawBytes: 8_388_608,
    },
  });
});
