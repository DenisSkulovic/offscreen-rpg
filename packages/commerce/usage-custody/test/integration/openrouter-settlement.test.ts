import assert from 'node:assert/strict';
import test from 'node:test';
// Cross-package proof loads the built inference normalizer from dist at runtime.
// @ts-expect-error resolved from packages/commerce/usage-custody/dist/test/integration after build
import { normalizeCompletion } from '../../../../../ai/inference/dist/providers/openrouter/normalize.js';
import { createSettlementPort } from '../../src/settlement/settlement.js';
import {
  buildEvidence,
  createSettlementTx,
  custodyStore,
  fixtureDispatchReceipt,
  openAiTrustedAuthority,
  settlementStore,
} from '../fixtures/settlement-harness.js';

const GEN_ID = 'gen-if-e1-10-cross-01';
const MODEL = 'openai/gpt-4o-mini';
const PROVIDER = 'OpenAI';

function usageBlock() {
  return {
    prompt_tokens: 100,
    completion_tokens: 50,
    total_tokens: 150,
    cost: 0.001,
  };
}

function toolChoices() {
  return [
    {
      finish_reason: 'tool_calls',
      message: {
        tool_calls: [
          {
            id: 'call_abc123',
            type: 'function',
            function: {
              name: 'read_source',
              arguments: JSON.stringify({ id: 'src-1' }),
            },
          },
        ],
      },
    },
  ];
}

function completionJson(overrides: Record<string, unknown> = {}): string {
  const {
    id = GEN_ID,
    model = MODEL,
    provider = PROVIDER,
    usage = usageBlock(),
    choices = toolChoices(),
  } = overrides;
  return JSON.stringify({ id, model, provider, usage, choices });
}

function openRouterSettlementPort() {
  const store = settlementStore();
  return {
    store,
    port: createSettlementPort(
      custodyStore(createSettlementTx(store), openAiTrustedAuthority()),
    ),
  };
}

test('OpenRouter completion normalizes into delivered finishAttempt without rewriting identity', async () => {
  const raw = completionJson();
  const observation = normalizeCompletion(raw, null, 'tool', 'read-then-result.v1');
  assert.equal(observation.kind, 'known-valid');
  if (observation.kind !== 'known-valid') {
    return;
  }
  assert.equal(observation.facts.reportedProvider, PROVIDER);
  assert.equal(observation.facts.reportedModel, MODEL);
  assert.equal(observation.facts.issuer, 'openrouter:production');

  const { store, port } = openRouterSettlementPort();
  const evidence = buildEvidence(observation);
  const finished = await port.finishAttempt(
    fixtureDispatchReceipt(),
    observation,
    evidence,
  );
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') {
    return;
  }
  assert.equal(finished.value.outcome, 'delivered');
  assert.equal(store.attempt.state, 'settled');
  assert.equal(store.attempt.outcome, 'delivered');
});

test('OpenRouter completion with id and incomplete metering retains exposure', async () => {
  const raw = completionJson({
    usage: {
      prompt_tokens: 10,
      completion_tokens: 5,
    },
  });
  const observation = normalizeCompletion(raw, null, 'tool', 'read-then-result.v1');
  assert.equal(observation.kind, 'unknown');
  if (observation.kind !== 'unknown') {
    return;
  }
  assert.equal(observation.externalGenerationId, GEN_ID);

  const { store, port } = openRouterSettlementPort();
  const evidence = buildEvidence(observation);
  const finished = await port.finishAttempt(
    fixtureDispatchReceipt(),
    observation,
    evidence,
  );
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') {
    return;
  }
  assert.equal(finished.value.outcome, 'uncertain');
  assert.equal(store.claims.length, 1);
  assert.equal(store.attempt.result, null);
  assert.equal(store.attempt.outcome, null);
  assert.equal(store.operation.state, 'uncertain');
});