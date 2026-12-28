import { expect, test } from 'vitest';

import { createEntitlementServices } from './entitlements.module.js';
import { FeatureService } from './feature.service.js';
import { FEATURES } from './feature.types.js';

test.each(['live_writing', 'other', ''])(
  "ENT-22 a check of '%s', which the catalog does not hold, is refused",
  async (feature) => {
    const features = new FeatureService();

    const refusal = await features.checkFeature({ userId: 'user-1', feature });

    expect(refusal).toStrictEqual({ kind: 'refused', code: 'invalid_input' });
  },
);

test('ENT-38 the catalog holds no feature', () => {
  expect(FEATURES).toStrictEqual([]);
});

test('ENT-31 the services are exactly the features', () => {
  expect(createEntitlementServices()).toStrictEqual({
    features: new FeatureService(),
  });
});
