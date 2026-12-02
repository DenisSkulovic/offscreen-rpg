import assert from 'node:assert/strict';
import test from 'node:test';
// Cross-package proof intentionally runs only after both owners have been built.
// @ts-expect-error resolved from packages/commerce/usage-custody/dist/test/integration after build
import { createStoredClaimLookup } from '../../../../../ai/inference/dist/operator-lookup.js';
import { createRecoveryPort, type ClaimedLookupRequest } from '../../src/settlement/recovery.js';
import {
  ATTEMPT_ID,
  OPERATION_ID,
  createSettlementTx,
  custodyStore,
} from '../fixtures/settlement-harness.js';
import {
  OR_GEN,
  OR_MODEL,
  OR_ISSUER,
  openAiOperator,
  orPartial,
  orClaimedStore,
} from '../fixtures/recovery-harness.js';

function lookupBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: OR_GEN,
    model: OR_MODEL,
    provider: 'OpenAI',
    native_tokens_prompt: 100,
    native_tokens_completion: 50,
    total_tokens: 150,
    total_cost: 0.001,
    ...overrides,
  });
}

test('reconcileClaimedAttempt composes with createStoredClaimLookup using recovery-produced input (openai -> OpenAI)', async () => {
  const store = orClaimedStore({
    attemptPartial: null,
    provenance: {
      schemaVersion: 1,
      transport: 'completion',
      wireHash: 'b'.repeat(64),
      attemptId: ATTEMPT_ID,
      observationDigest: 'd'.repeat(64),
      partial: orPartial({ inputTokens: 100 }),
    },
  });
  const seen: ClaimedLookupRequest[] = [];
  const urls: string[] = [];
  const stored = createStoredClaimLookup(
    async (request: { url: string }) => {
      urls.push(request.url);
      return { status: 200, text: lookupBody() };
    },
  );
  const result = await createRecoveryPort(
    custodyStore(createSettlementTx(store), openAiOperator()),
  ).reconcileClaimedAttempt(OPERATION_ID, ATTEMPT_ID, async (input) => {
    seen.push(input);
    return stored(input);
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.expectedProvider, 'OpenAI');
  assert.equal(seen[0]?.expectedModel, OR_MODEL);
  assert.equal(seen[0]?.issuer, OR_ISSUER);
  assert.equal(seen[0]?.partial.inputTokens, 100);
  assert.equal(urls.length, 1);
  assert.equal(result.kind, 'ok');
  if (result.kind === 'ok') {
    assert.equal(result.value.outcome, 'failed-known-usage');
  }
  assert.equal(store.attempt.state, 'settled');
});
