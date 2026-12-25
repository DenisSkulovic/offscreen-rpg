import { expect, test } from 'vitest';

import {
  acceptDelta,
  CHAIN_POLICY,
  deltaAllowed,
} from './chain-policy.rules.js';
import type { DeltaBase } from './chain-policy.rules.js';

// The reconstruction cap is 128 MiB, the text limit 8 MiB.
const CAP = 134_217_728;

function makeBase(changes: Partial<DeltaBase> = {}): DeltaBase {
  return { depth: 0, chainBytes: 0, liveDependents: 0, ...changes };
}

test.each([
  { depth: 31, liveDependents: 0, textBytes: 100, allowed: true },
  { depth: 32, liveDependents: 0, textBytes: 100, allowed: false },
  { depth: 0, liveDependents: 15, textBytes: 100, allowed: true },
  { depth: 0, liveDependents: 16, textBytes: 100, allowed: false },
  { depth: 3, liveDependents: 0, textBytes: CAP / 5, allowed: true },
  { depth: 3, liveDependents: 0, textBytes: CAP / 5 + 1, allowed: false },
  { depth: 14, liveDependents: 0, textBytes: 8_388_608, allowed: true },
  { depth: 15, liveDependents: 0, textBytes: 8_388_608, allowed: false },
])(
  'TV-11 a base at depth $depth with $liveDependents dependents takes a delta of $textBytes text bytes: $allowed',
  ({ depth, liveDependents, textBytes, allowed }) => {
    const base = makeBase({ depth, liveDependents });

    expect(deltaAllowed(base, textBytes)).toBe(allowed);
  },
);

test("TV-11 deltaAllowed applies the caller's own dependent limit", () => {
  const policy = { ...CHAIN_POLICY, maxDependents: 0 };

  expect(deltaAllowed(makeBase(), 100, policy)).toBe(false);
});

test.each([
  // The chain is within 2000 but the delta is not small, and no full size is known.
  { deltaBytes: 1900, fullBytes: undefined, accepted: false },
  { deltaBytes: 1900, fullBytes: 1901, accepted: true },
  // The chain would be 2001.
  { deltaBytes: 1901, fullBytes: 5000, accepted: false },
  // Under a quarter of the text.
  { deltaBytes: 249, fullBytes: undefined, accepted: true },
  { deltaBytes: 250, fullBytes: undefined, accepted: false },
  { deltaBytes: 250, fullBytes: 251, accepted: true },
  { deltaBytes: 250, fullBytes: 250, accepted: false },
])(
  'TV-12 TV-50 a delta of $deltaBytes bytes beside a full frame of $fullBytes is kept: $accepted',
  ({ deltaBytes, fullBytes, accepted }) => {
    const base = makeBase({ depth: 1, chainBytes: 100 });

    const kept = acceptDelta(base, {
      textBytes: 1000,
      deltaBytes,
      fullBytes,
    });

    expect(kept).toBe(accepted);
  },
);

test("TV-12 acceptDelta applies the caller's own chain factor", () => {
  const policy = { ...CHAIN_POLICY, maxChainFactor: 0 };

  const kept = acceptDelta(
    makeBase(),
    { textBytes: 1000, deltaBytes: 1 },
    policy,
  );

  expect(kept).toBe(false);
});
