import { expect, test } from 'vitest';
import { ConfigurationError } from '../config/env.errors.js';
import { checkHistoryRetention } from './history-retention.rules.js';

const refusal = new ConfigurationError(
  'Invalid Worker configuration: TEMPORAL_HISTORY_RETENTION',
);

test('WRK-70 a namespace with the declared retention passes', () => {
  const check = () => {
    checkHistoryRetention(259_200, 259_200);
  };

  expect(check).not.toThrow();
});

test.each([
  { reported: 259_199 },
  { reported: 259_201 },
  { reported: undefined },
])(
  'WRK-70 a reported retention of $reported against 3 days refuses the start',
  ({ reported }) => {
    const check = () => {
      checkHistoryRetention(259_200, reported);
    };

    expect(check).toThrow(refusal);
  },
);
