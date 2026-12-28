import { expect, test } from 'vitest';

import { createEntitlementServices } from './entitlements.module.js';

test.each(['live_writing', 'other', ''])(
  "ENT-22 a check of '%s', which the catalog does not hold, is refused",
  async (feature) => {
    const { features } = createEntitlementServices();

    const refusal = await features.checkFeature({ userId: 'user-1', feature });

    expect(refusal).toStrictEqual({ kind: 'refused', code: 'invalid_input' });
  },
);
