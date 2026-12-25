import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  acceptDelta,
  CHAIN_POLICY,
  deltaAllowed,
  type DeltaBase,
} from './chain-policy.rules.js';

const base = (facts: Partial<DeltaBase> = {}): DeltaBase => ({
  depth: 0,
  chainBytes: 0,
  liveDependents: 0,
  ...facts,
});

test('TV-11 deltaAllowed boundary table', () => {
  assert.equal(deltaAllowed(base({ depth: 31 }), 100), true);
  assert.equal(deltaAllowed(base({ depth: 32 }), 100), false);
  assert.equal(deltaAllowed(base({ liveDependents: 15 }), 100), true);
  assert.equal(deltaAllowed(base({ liveDependents: 16 }), 100), false);
  // The reconstruction cap is 128 MiB, the text limit 8 MiB.
  const cap = 134_217_728;
  assert.equal(deltaAllowed(base({ depth: 3 }), cap / 5), true);
  assert.equal(deltaAllowed(base({ depth: 3 }), cap / 5 + 1), false);
  assert.equal(deltaAllowed(base({ depth: 14 }), 8_388_608), true);
  assert.equal(deltaAllowed(base({ depth: 15 }), 8_388_608), false);
  assert.equal(
    deltaAllowed(base(), 100, { ...CHAIN_POLICY, maxDependents: 0 }),
    false,
  );
});

test('TV-12 TV-50 acceptDelta boundary table', () => {
  const facts = base({ depth: 1, chainBytes: 100 });
  const accept = (deltaBytes: number, fullBytes?: number) =>
    acceptDelta(facts, { textBytes: 1000, deltaBytes, fullBytes });
  assert.equal(accept(1900), false); // chain 2000 ok but not small, no full size
  assert.equal(accept(1900, 1901), true);
  assert.equal(accept(1901, 5000), false); // chain 2001 > 2000
  assert.equal(accept(249), true); // < quarter
  assert.equal(accept(250), false); // not < quarter, no full size
  assert.equal(accept(250, 251), true);
  assert.equal(accept(250, 250), false);
});

test("TV-12 acceptDelta applies the caller's own chain factor", () => {
  assert.equal(
    acceptDelta(
      base(),
      { textBytes: 1000, deltaBytes: 1 },
      { ...CHAIN_POLICY, maxChainFactor: 0 },
    ),
    false,
  );
});
