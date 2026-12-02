import assert from 'node:assert/strict';
import test from 'node:test';
import type { KnownFacts, KnownUsage, StoredResult } from '../../../src/contracts.js';
import {
  decideSettledReplay,
  settledReplayReturnsStoredFailure,
} from '../../../src/settlement/terminal-receipts.js';
import {
  validateDeliveredResult,
  validateKnownUsage,
} from '../../../src/settlement/observation-validation.js';

function baseUsage(overrides: Partial<KnownUsage> = {}): KnownUsage {
  return Object.freeze({
    inputTokens: 100,
    generatedTokens: 20,
    totalTokens: 120,
    reasoningTokens: null,
    cachedRead: null,
    cachedWrite: null,
    costLexeme: 'micro',
    chargedMicrousd: '1000',
    calculatedMicrousd: null,
    ...overrides,
  });
}

function baseFacts(overrides: Partial<KnownFacts> = {}): KnownFacts {
  return Object.freeze({
    ...baseUsage(),
    issuer: 'openai',
    externalGenerationId: 'gen-1',
    reportedModel: 'gpt-test',
    reportedProvider: 'openai',
    ...overrides,
  });
}

test('validateKnownUsage rejects input+generated !== total even when total is larger', () => {
  assert.equal(
    validateKnownUsage(
      baseUsage({ inputTokens: 10, generatedTokens: 5, totalTokens: 20 }),
    ),
    false,
  );
  assert.equal(
    validateKnownUsage(
      baseUsage({ inputTokens: 10, generatedTokens: 5, totalTokens: 16 }),
    ),
    false,
  );
});

test('validateKnownUsage rejects reasoning above generated; equality is valid', () => {
  assert.equal(
    validateKnownUsage(
      baseUsage({
        generatedTokens: 10,
        totalTokens: 110,
        reasoningTokens: 11,
      }),
    ),
    false,
  );
  assert.equal(
    validateKnownUsage(
      baseUsage({
        generatedTokens: 10,
        totalTokens: 110,
        reasoningTokens: 10,
      }),
    ),
    true,
  );
});

test('validateKnownUsage enforces cache counts and sum within input', () => {
  assert.equal(
    validateKnownUsage(
      baseUsage({ inputTokens: 50, cachedRead: 51, totalTokens: 70 }),
    ),
    false,
  );
  assert.equal(
    validateKnownUsage(
      baseUsage({ inputTokens: 50, cachedWrite: 51, totalTokens: 70 }),
    ),
    false,
  );
  assert.equal(
    validateKnownUsage(
      baseUsage({
        inputTokens: 50,
        cachedRead: 30,
        cachedWrite: 25,
        totalTokens: 70,
      }),
    ),
    false,
  );
  assert.equal(
    validateKnownUsage(
      baseUsage({
        inputTokens: 50,
        cachedRead: 20,
        cachedWrite: 30,
        totalTokens: 70,
      }),
    ),
    true,
  );
});

function toolResult(
  overrides: Partial<StoredResult> & { input?: string } = {},
): StoredResult {
  const input =
    overrides.input ??
    '{"id":"src-1"}';
  const { input: _ignored, ...rest } = overrides;
  return Object.freeze({
    phase: 'tool',
    finishReason: 'tool-calls',
    usage: baseUsage(),
    content: Object.freeze([
      Object.freeze({
        type: 'tool-call' as const,
        toolName: 'read_source' as const,
        toolCallId: 'call-1',
        input,
      }),
    ]),
    ...rest,
  }) as StoredResult;
}

function terminalResult(
  overrides: Partial<StoredResult> & { text?: string } = {},
): StoredResult {
  const text =
    overrides.text ??
    '{"answer":"done"}';
  const { text: _ignored, ...rest } = overrides;
  return Object.freeze({
    phase: 'terminal',
    finishReason: 'stop',
    usage: baseUsage(),
    content: Object.freeze([
      Object.freeze({
        type: 'text' as const,
        text,
      }),
    ]),
    ...rest,
  }) as StoredResult;
}

test('validateDeliveredResult rejects malformed tool and terminal payloads', () => {
  const facts = baseFacts();
  assert.equal(
    validateDeliveredResult(
      {
        ...toolResult(),
        content: Object.freeze([
          Object.freeze({
            type: 'tool-call' as const,
            toolName: 'read_source' as const,
            toolCallId: 'a',
            input: '{"id":"x"}',
          }),
          Object.freeze({
            type: 'tool-call' as const,
            toolName: 'read_source' as const,
            toolCallId: 'b',
            input: '{"id":"y"}',
          }),
        ]),
      },
      'tool',
      facts,
    ),
    false,
  );
  assert.equal(
    validateDeliveredResult(
      terminalResult({ finishReason: 'tool-calls' }),
      'terminal',
      facts,
    ),
    false,
  );
  assert.equal(
    validateDeliveredResult(
      toolResult({ extraField: 'nope' } as unknown as StoredResult),
      'tool',
      facts,
    ),
    false,
  );
  assert.equal(
    validateDeliveredResult(
      toolResult({ input: '{"id":"src-1" }' }),
      'tool',
      facts,
    ),
    false,
  );
  assert.equal(
    validateDeliveredResult(
      terminalResult({ text: '{"answer":1}' }),
      'terminal',
      facts,
    ),
    false,
  );
});

test('settled replay prefers stored failure over incoming known-valid delivery', () => {
  const identityMatches = true;
  assert.equal(
    settledReplayReturnsStoredFailure({
      storedOutcome: 'failed-known-usage',
      observationKind: 'known-valid',
      identityMatches,
    }),
    true,
  );
  const decision = decideSettledReplay({
    identityMatches,
    storedOutcome: 'failed-known-usage',
    evidenceTransport: 'completion',
  });
  assert.deepEqual(decision, { action: 'replay' });
  assert.notEqual(decision.action, 'delivered' as never);
});

test('validateKnownUsage still requires parseable charged microusd', () => {
  assert.equal(
    validateKnownUsage(
      baseUsage({ chargedMicrousd: 'not-a-number' }),
    ),
    false,
  );
  assert.equal(validateKnownUsage(baseUsage({ chargedMicrousd: '1' })), true);
});