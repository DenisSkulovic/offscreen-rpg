// Specification: what a sent call cost, from its reply and the reservation (MEX-13, MEX-14, MEX-27).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { StepEvidence } from '@offscreen/models/execution';
import {
  PRICES,
  reported,
  sentOutcome,
  unstated,
} from '../../test/fixtures/call-world.js';
import { chargeFor } from './charge.rules.js';

const priceList = {
  inputMicrousdPerMillionTokens: 150_000,
  cachedInputMicrousdPerMillionTokens: 75_000,
  outputMicrousdPerMillionTokens: 600_000,
};

/** A reply without evidence is one that names none at all. */
function charged(evidence: StepEvidence | undefined) {
  const { evidence: _reported, ...bare } = sentOutcome();
  return chargeFor(PRICES, 1_000n, {
    ...bare,
    ...(evidence !== undefined && { evidence }),
  });
}

it('MEX-13 MEX-64 MEX-65 MEX-66 a stated cost is reported with its token measurements and prices', () => {
  assert.deepEqual(charged(reported()), {
    costUsd: '0.000123',
    basis: 'reported',
    effectId: 'gen-1',
    measurements: { input_tokens: 4, output_tokens: 3 },
    priceList,
  });
});

it('MEX-13 MEX-14 MEX-27 MEX-68 a reply that states nothing, or names two ids, costs the reservation, estimated', () => {
  const cases = [
    { evidence: unstated(['gen-1']), effectId: 'gen-1' },
    { evidence: unstated(), effectId: null },
    { evidence: undefined, effectId: null },
  ];
  for (const { evidence, effectId } of cases) {
    assert.deepEqual(charged(evidence), {
      costUsd: '0.001000000000',
      basis: 'estimated',
      effectId,
      priceList,
    });
  }
  // Two ids contradict each other: none is kept, and the reply's cost is not read.
  assert.deepEqual(charged(reported(['gen-1', 'gen-2'])), {
    costUsd: '0.001000000000',
    basis: 'estimated',
    effectId: null,
    contradictoryEffect: true,
    measurements: { input_tokens: 4, output_tokens: 3 },
    priceList,
  });
});

it('MEX-65 the cached input the reply states is measured with the other counts', () => {
  assert.deepEqual(
    charged({
      effectIds: ['gen-1'],
      usage: { input: 4, cachedInput: 2, output: 3 },
    }).measurements,
    { input_tokens: 4, cached_input_tokens: 2, output_tokens: 3 },
  );
});

it('MEX-65 a count the reply does not state leaves the measurements out', () => {
  for (const usage of [{ input: 4 }, { output: 3 }]) {
    assert.equal(
      'measurements' in charged({ effectIds: [], usage }),
      false,
      JSON.stringify(usage),
    );
  }
});

it('MEX-13 a reply with counts and no cost is rated at the route’s prices', () => {
  const { costUsd, basis } = charged({
    effectIds: ['gen-1'],
    usage: { input: 1_000, output: 500 },
  });
  assert.deepEqual([costUsd, basis], ['0.000450000000', 'estimated']);
});

it('MEX-13 a refused reply costs nothing', () => {
  const { costUsd, basis } = charged({ ...unstated(), status: 401 });
  assert.deepEqual([costUsd, basis], ['0', 'reported']);
});
