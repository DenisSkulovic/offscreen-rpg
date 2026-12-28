import { expect, test } from 'vitest';

import { FeatureService } from './feature.service.js';

test.each(['live_writing', 'other', ''])(
  "ENT-22 a check of '%s', which the catalog does not hold, is refused",
  async (feature) => {
    const features = new FeatureService();

    const refusal = await features.checkFeature({ userId: 'user-1', feature });

    expect(refusal).toStrictEqual({ kind: 'refused', code: 'invalid_input' });
  },
);
