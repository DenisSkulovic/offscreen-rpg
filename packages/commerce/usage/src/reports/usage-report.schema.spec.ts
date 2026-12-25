import { expect, test } from 'vitest';
import { spendingInput } from './usage-report.schema.js';

const SCOPE = { source: 'llm', provider: 'openrouter', item: 'model' };

/** Whether the page is accepted; what a case does not say is a first page of one scope. */
function isAccepted(changes: Record<string, unknown>): boolean {
  return spendingInput.safeParse({
    userId: 'user-1',
    mode: 'live',
    after: null,
    limit: 1,
    ...changes,
  }).success;
}

test.each([
  { limit: 0, accepted: false },
  { limit: 1, accepted: true },
  { limit: 100, accepted: true },
  { limit: 101, accepted: false },
  { limit: 1.5, accepted: false },
])(
  'USG-65 whether a page of $limit scopes may be asked for: $accepted',
  ({ limit, accepted }) => {
    expect(isAccepted({ limit })).toBe(accepted);
  },
);

test.each([
  { bytes: 0, accepted: false },
  { bytes: 256, accepted: true },
  { bytes: 257, accepted: false },
])(
  'USG-46 USG-269 whether a page may name a user of $bytes bytes: $accepted',
  ({ bytes, accepted }) => {
    expect(isAccepted({ userId: 'x'.repeat(bytes) })).toBe(accepted);
  },
);

test.each([
  { after: null, accepted: true },
  { after: SCOPE, accepted: true },
  { after: { ...SCOPE, source: null }, accepted: false },
  { after: undefined, accepted: false },
])(
  'USG-65 USG-84 whether a page may start after $after: $accepted',
  ({ after, accepted }) => {
    expect(isAccepted({ after })).toBe(accepted);
  },
);
