import assert from 'node:assert/strict';
import test from 'node:test';

import { canonicalJson } from '../../dist/requests/canonical-json.js';
import {
  normalizeCompletion,
  normalizeGenerationLookup,
} from '../../dist/providers/openrouter/normalize.js';

const GEN_ID = 'gen-test-receipt-01';
const MODEL = 'openai/gpt-4o-mini';
const PROVIDER = 'OpenAI';

function usageBlock(costLexeme = '0.001') {
  return {
    prompt_tokens: 100,
    completion_tokens: 50,
    total_tokens: 150,
    cost: JSON.parse(costLexeme),
  };
}

function terminalChoices(contentObject) {
  const content = JSON.stringify(contentObject);
  return [
    {
      finish_reason: 'stop',
      message: { content },
    },
  ];
}

function toolChoices(toolCallId = 'call_abc123', args = { id: 'src-1' }) {
  return [
    {
      finish_reason: 'tool_calls',
      message: {
        tool_calls: [
          {
            id: toolCallId,
            type: 'function',
            function: {
              name: 'read_source',
              arguments: JSON.stringify(args),
            },
          },
        ],
      },
    },
  ];
}

function completionJson(overrides = {}) {
  const {
    id = GEN_ID,
    model = MODEL,
    provider = PROVIDER,
    usage = usageBlock(),
    choices = terminalChoices({ answer: 'ok' }),
  } = overrides;
  return JSON.stringify({ id, model, provider, usage, choices });
}

function assertNoKnownValid(observation) {
  assert.notEqual(observation.kind, 'known-valid');
}

function lookupPrior(overrides = {}) {
  const {
    prior: priorOverrides,
    ...topOverrides
  } = overrides;
  return {
    externalGenerationId: GEN_ID,
    reportedModel: MODEL,
    reportedProvider: PROVIDER,
    prior: {
      issuer: 'openrouter:production',
      externalGenerationId: GEN_ID,
      reportedModel: MODEL,
      reportedProvider: PROVIDER,
      inputTokens: 100,
      generatedTokens: 50,
      totalTokens: 150,
      reasoningTokens: null,
      cachedRead: null,
      cachedWrite: null,
      costLexeme: '0.001',
      chargedMicrousd: '1000',
      calculatedMicrousd: null,
      ...priorOverrides,
    },
    ...topOverrides,
  };
}

function lookupJson(overrides = {}) {
  const base = {
    id: GEN_ID,
    model: MODEL,
    provider: PROVIDER,
    native_tokens_prompt: 100,
    native_tokens_completion: 50,
    total_tokens: 150,
    total_cost: 0.001,
  };
  return JSON.stringify({ ...base, ...overrides });
}

test('malformed usage yields unknown partial facts', () => {
  const raw = completionJson({
    usage: {
      prompt_tokens: 10,
      completion_tokens: 5,
      total_tokens: 20,
    },
  });
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.equal(obs.kind, 'unknown');
  assert.equal(obs.code, 'provider-unknown');
  assert.equal(obs.partial.inputTokens, null);
  assert.equal(obs.partial.generatedTokens, null);
  assert.equal(obs.partial.totalTokens, null);
  assert.equal(obs.partial.costLexeme, null);
  assert.equal(obs.partial.chargedMicrousd, null);
});

test('header and body generation ids that disagree yield unknown with null id', () => {
  const raw = completionJson();
  const obs = normalizeCompletion(raw, 'gen-header-other', 'terminal', 'direct.v1');
  assert.equal(obs.kind, 'unknown');
  assert.equal(obs.externalGenerationId, null);
  assert.equal(obs.partial.inputTokens, 100);
  assert.equal(obs.partial.generatedTokens, 50);
  assert.equal(obs.partial.totalTokens, 150);
  assert.equal(obs.partial.costLexeme, '0.001');
  assert.notEqual(obs.partial.chargedMicrousd, null);
});

test('absent cache and reasoning stay null not zero', () => {
  const raw = completionJson();
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.equal(obs.kind, 'known-valid');
  assert.equal(obs.result.usage.cachedRead, null);
  assert.equal(obs.result.usage.cachedWrite, null);
  assert.equal(obs.result.usage.reasoningTokens, null);
  assert.equal(obs.result.usage.calculatedMicrousd, null);
});

test('known charge with invalid route is known-invalid not success', () => {
  const raw = completionJson({ model: 'wrong/model', provider: 'WrongCo' });
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.equal(obs.kind, 'known-invalid');
  assert.equal(obs.code, 'provider-invalid');
  assert.equal(obs.facts.chargedMicrousd, '1000');
});

test('known charge with invalid terminal schema is known-invalid', () => {
  const raw = completionJson({
    choices: terminalChoices({ not_answer: 'x' }),
  });
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.equal(obs.kind, 'known-invalid');
});

test('known charge with invalid tool call id is known-invalid', () => {
  const raw = completionJson({
    choices: toolChoices(''),
  });
  const obs = normalizeCompletion(raw, null, 'tool', 'read-then-result.v1');
  assert.equal(obs.kind, 'known-invalid');
});

test('known charge with invalid read arguments is known-invalid', () => {
  const raw = completionJson({
    choices: toolChoices('call_abc123', { id: '' }),
  });
  const obs = normalizeCompletion(raw, null, 'tool', 'read-then-result.v1');
  assert.equal(obs.kind, 'known-invalid');
});

test('exact terminal StoredResult shape', () => {
  const raw = completionJson({ choices: terminalChoices({ answer: 'hello' }) });
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.equal(obs.kind, 'known-valid');
  const expectedText = canonicalJson({ answer: 'hello' });
  assert.deepEqual(obs.result, {
    phase: 'terminal',
    content: [{ type: 'text', text: expectedText }],
    finishReason: 'stop',
    usage: obs.result.usage,
  });
  assert.equal(obs.result.content.length, 1);
});

test('exact tool StoredResult shape', () => {
  const args = { id: 'src-1' };
  const raw = completionJson({ choices: toolChoices('call_abc123', args) });
  const obs = normalizeCompletion(raw, null, 'tool', 'read-then-result.v1');
  assert.equal(obs.kind, 'known-valid');
  const expectedInput = canonicalJson(args);
  assert.deepEqual(obs.result, {
    phase: 'tool',
    content: [
      {
        type: 'tool-call',
        toolCallId: 'call_abc123',
        toolName: 'read_source',
        input: expectedInput,
      },
    ],
    finishReason: 'tool-calls',
    usage: obs.result.usage,
  });
});

test('oversized generation id refuses identity and yields unknown', () => {
  const hugeId = `gen-${'a'.repeat(300)}`;
  const raw = completionJson({ id: hugeId });
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.equal(obs.kind, 'unknown');
  assert.equal(obs.externalGenerationId, null);
  assertNoKnownValid(obs);
});

test('control character in generation id refuses identity', () => {
  const raw = completionJson({ id: 'gen-\u0001-bad' });
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.equal(obs.kind, 'unknown');
  assert.equal(obs.externalGenerationId, null);
});

test('malformed generation id type yields unknown', () => {
  const body = JSON.parse(completionJson());
  body.id = 12345;
  const raw = JSON.stringify(body);
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.equal(obs.kind, 'unknown');
  assert.equal(obs.externalGenerationId, null);
});

test('duplicate nested JSON keys in tool arguments never yield known-valid', () => {
  const dupArgs =
    '{"id":"src-1","\\u0069\\u0064":"dup"}';
  const choices = [
    {
      finish_reason: 'tool_calls',
      message: {
        tool_calls: [
          {
            id: 'call_abc123',
            type: 'function',
            function: {
              name: 'read_source',
              arguments: dupArgs,
            },
          },
        ],
      },
    },
  ];
  const raw = completionJson({ choices });
  const obs = normalizeCompletion(raw, null, 'tool', 'read-then-result.v1');
  assertNoKnownValid(obs);
  assert.equal(obs.kind, 'known-invalid');
});

test('invalid terminal content with complete charge is known-invalid', () => {
  const choices = [
    {
      finish_reason: 'stop',
      message: {
        content: '{"answer":1}',
      },
    },
  ];
  const raw = completionJson({ choices });
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.equal(obs.kind, 'known-invalid');
});

test('generation lookup wrong id does not return success', () => {
  const raw = lookupJson({ id: 'gen-wrong-id' });
  const obs = normalizeGenerationLookup(raw, lookupPrior());
  assert.equal(obs.kind, 'unknown');
  assert.equal(obs.externalGenerationId, null);
  assertNoKnownValid(obs);
});

test('generation lookup conflicting native metering does not refund or succeed', () => {
  const raw = lookupJson({ native_tokens_prompt: 999 });
  const obs = normalizeGenerationLookup(raw, lookupPrior());
  assert.equal(obs.kind, 'unknown');
  assert.equal(obs.externalGenerationId, GEN_ID);
  assertNoKnownValid(obs);
});

test('generation lookup matching prior returns known-invalid not known-valid', () => {
  const raw = lookupJson();
  const obs = normalizeGenerationLookup(raw, lookupPrior());
  assert.equal(obs.kind, 'known-invalid');
  assert.equal(obs.code, 'provider-invalid');
  assert.equal(obs.facts.externalGenerationId, GEN_ID);
});

test('wire provider OpenAI accepted for registered openai route', () => {
  const raw = completionJson({ provider: 'OpenAI' });
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.equal(obs.kind, 'known-valid');
  assert.equal(obs.facts.reportedProvider, 'OpenAI');
});

test('lowercase openai returned provider is not accepted as known-valid', () => {
  const raw = completionJson({ provider: 'openai' });
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.notEqual(obs.kind, 'known-valid');
});

test('uppercase OPENAI returned provider is not accepted as known-valid', () => {
  const raw = completionJson({ provider: 'OPENAI' });
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.notEqual(obs.kind, 'known-valid');
});

test('unresolved identity includes explicit null issuer and externalGenerationId in partial', () => {
  const raw = completionJson({ id: 'gen-\u0001-bad' });
  const obs = normalizeCompletion(raw, null, 'terminal', 'direct.v1');
  assert.equal(obs.kind, 'unknown');
  assert.equal(obs.partial.issuer, 'openrouter:production');
  assert.equal(obs.partial.externalGenerationId, null);
});

test('contradictory generation id does not populate externalGenerationId', () => {
  const raw = completionJson();
  const obs = normalizeCompletion(raw, 'gen-header-other', 'terminal', 'direct.v1');
  assert.equal(obs.externalGenerationId, null);
  assert.equal(obs.partial.externalGenerationId, null);
});

test('lookup prior with absent metering can become known-invalid when returned metering is complete', () => {
  const raw = lookupJson();
  const obs = normalizeGenerationLookup(
    raw,
    lookupPrior({
      prior: {
        issuer: 'openrouter:production',
        externalGenerationId: GEN_ID,
        reportedModel: MODEL,
        reportedProvider: PROVIDER,
        inputTokens: null,
        generatedTokens: null,
        totalTokens: null,
        reasoningTokens: null,
        cachedRead: null,
        cachedWrite: null,
        costLexeme: null,
        chargedMicrousd: null,
        calculatedMicrousd: null,
      },
    }),
  );
  assert.equal(obs.kind, 'known-invalid');
  assert.notEqual(obs.kind, 'known-valid');
});
