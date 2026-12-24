import assert from 'node:assert/strict';
import { test } from 'vitest';

import { changeRow, stateRow } from '../test/fixtures/rows.js';
import { toFeatureView } from './feature-view.mapper.js';

test('ENT-10 a feature never changed comes from the default with no version or last change', () => {
  assert.deepEqual(toFeatureView('live_writing', undefined), {
    feature: 'live_writing',
    kind: 'boolean',
    held: false,
    source: 'default',
    version: null,
    lastChange: null,
  });
});

test('ENT-10 a changed feature shows its state and the last change’s operator, reason and time', () => {
  for (const held of [true, false]) {
    assert.deepEqual(
      toFeatureView('live_writing', {
        state: stateRow({ held, version: 3 }),
        change: changeRow({
          held,
          version: 3,
          operatorId: 'operator-2',
          reason: 'review',
          changedAt: new Date('2026-12-02T03:04:05.006Z'),
        }),
      }),
      {
        feature: 'live_writing',
        kind: 'boolean',
        held,
        source: 'operator',
        version: 3,
        lastChange: {
          operator: 'operator-2',
          reason: 'review',
          at: '2026-12-02T03:04:05.006Z',
        },
      },
    );
  }
});
