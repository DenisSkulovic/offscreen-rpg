import { expect, test } from 'vitest';

import { makeRecord, makeState } from '../test/fixtures/rows.js';
import { toFeatureView } from './feature-view.mapper.js';

test('ENT-10 a feature never changed comes from the default, with no version and no last change', () => {
  expect(toFeatureView('live_writing', undefined)).toStrictEqual({
    feature: 'live_writing',
    kind: 'boolean',
    held: false,
    source: 'default',
    version: undefined,
    lastChange: undefined,
  });
});

test.each([{ held: true }, { held: false }])(
  'ENT-10 a feature changed to held $held shows who changed it, why and when',
  ({ held }) => {
    const at = new Date('2026-12-02T03:04:05.006Z');
    const change = makeRecord({
      operatorId: 'operator-2',
      reason: 'review',
      changedAt: at,
    });

    const view = toFeatureView('live_writing', {
      state: makeState({ held, version: 3 }),
      change,
    });

    expect(view).toStrictEqual({
      feature: 'live_writing',
      kind: 'boolean',
      held,
      source: 'operator',
      version: 3,
      lastChange: { operator: 'operator-2', reason: 'review', at },
    });
  },
);
