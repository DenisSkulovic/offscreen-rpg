import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import {
  E1_PINNED_SOURCE_DIGEST,
  prepareWire,
} from '../../dist/requests/wire.js';
import { E1_RECIPE_REGISTRY } from '../../dist/requests/recipe-contract.js';

const BYTE_LIMIT = 32_768;

const DIRECT_INSTRUCTIONS = E1_RECIPE_REGISTRY.recipes.find(
  (entry) => entry.id === 'direct.v1',
).instructions;
const READ_INSTRUCTIONS = E1_RECIPE_REGISTRY.recipes.find(
  (entry) => entry.id === 'read-then-result.v1',
).instructions;
const READ_TOOL = E1_RECIPE_REGISTRY.recipes.find(
  (entry) => entry.id === 'read-then-result.v1',
).tool;
const RESULT_NAME = E1_RECIPE_REGISTRY.result.name;
const RESULT_SCHEMA = E1_RECIPE_REGISTRY.result.schema;

const LITERAL_DIRECT_BODY =
  '{"model":"openai/gpt-4o-mini","messages":[{"role":"system","content":"Return one JSON object with the answer field. Do not call tools."},{"role":"user","content":"hello"}],"response_format":{"type":"json_schema","json_schema":{"name":"result_v1","strict":true,"schema":{"type":"object","properties":{"answer":{"type":"string"}},"required":["answer"],"additionalProperties":false}}},"max_tokens":1024,"stream":false,"provider":{"only":["openai"],"order":["openai"],"allow_fallbacks":false,"require_parameters":true,"data_collection":"deny","zdr":true,"max_price":{"prompt":0.15,"completion":0.6,"request":0}}}';
const LITERAL_DIRECT_SHA256 =
  '3a03c863c8a784701b26f90323207cf7d74cd9c9c8a137261fd46014774b4acf';

const LITERAL_TOOL_BODY =
  '{"model":"openai/gpt-4o-mini","messages":[{"role":"system","content":"Call read_source exactly once. Use its result to return one JSON object with the answer field."},{"role":"user","content":"read please"}],"tools":[{"type":"function","function":{"name":"read_source","description":"Read pinned source","parameters":{"type":"object","properties":{"id":{"type":"string"}},"required":["id"],"additionalProperties":false},"strict":true}}],"tool_choice":{"type":"function","function":{"name":"read_source"}},"max_tokens":1024,"stream":false,"provider":{"only":["openai"],"order":["openai"],"allow_fallbacks":false,"require_parameters":true,"data_collection":"deny","zdr":true,"max_price":{"prompt":0.15,"completion":0.6,"request":0}}}';
const LITERAL_TOOL_SHA256 =
  '9ec2a1558c3e99195f84f0343a4b6168a8aa873a3038008a3aa1ed5fc388d43b';

const LITERAL_TERMINAL_AFTER_TOOL_BODY =
  '{"model":"openai/gpt-4o-mini","messages":[{"role":"system","content":"Call read_source exactly once. Use its result to return one JSON object with the answer field."},{"role":"user","content":"go"},{"role":"assistant","content":null,"tool_calls":[{"id":"call_abc123","type":"function","function":{"name":"read_source","arguments":"{\\"id\\":\\"src-1\\"}"}}]},{"role":"tool","tool_call_id":"call_abc123","content":"source content"}],"response_format":{"type":"json_schema","json_schema":{"name":"result_v1","strict":true,"schema":{"type":"object","properties":{"answer":{"type":"string"}},"required":["answer"],"additionalProperties":false}}},"max_tokens":1024,"stream":false,"provider":{"only":["openai"],"order":["openai"],"allow_fallbacks":false,"require_parameters":true,"data_collection":"deny","zdr":true,"max_price":{"prompt":0.15,"completion":0.6,"request":0}}}';
const LITERAL_TERMINAL_AFTER_TOOL_SHA256 =
  '306f425370c3daddbd757e42b47eb8ba903c7f7913e90ef968c1b96dc1389524';

const MULTIBYTE_USER_TEXT = 'café ☕';
const LITERAL_MULTIBYTE_SHA256 =
  '20fa7088681091192ba133aad01e5a65b01803afbc5a801808b32b5be35540fc';

/** @returns {import('../../dist/requests/wire.js').PrepareWireInput} */
function wireInput(overrides) {
  return {
    sourceDigest: E1_PINNED_SOURCE_DIGEST,
    byteLimit: BYTE_LIMIT,
    priorToolCall: null,
    ...overrides,
  };
}

function sha256Utf8(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** @returns {NonNullable<import('@ai-sdk/provider').LanguageModelV4CallOptions['responseFormat']>} */
function responseFormatFromRegistry() {
  return {
    type: 'json',
    name: RESULT_NAME,
    schema: RESULT_SCHEMA,
  };
}

/** @returns {NonNullable<import('@ai-sdk/provider').LanguageModelV4CallOptions['responseFormat']>} */
function responseFormatInlineLiteral() {
  return {
    type: 'json',
    name: RESULT_NAME,
    schema: {
      type: 'object',
      properties: {
        answer: {
          type: 'string',
        },
      },
      required: ['answer'],
      additionalProperties: false,
    },
  };
}

function readSourceToolDefinition() {
  return {
    type: 'function',
    name: READ_TOOL.name,
    description: READ_TOOL.description,
    inputSchema: READ_TOOL.schema,
    strict: true,
  };
}

/** @param {string} userText @param {ReturnType<typeof responseFormatFromRegistry>} [responseFormat] */
function directTerminalOptions(userText, responseFormat = responseFormatFromRegistry()) {
  return {
    maxOutputTokens: 1024,
    responseFormat,
    toolChoice: { type: 'none' },
    prompt: [
      { role: 'system', content: DIRECT_INSTRUCTIONS },
      { role: 'user', content: [{ type: 'text', text: userText }] },
    ],
  };
}

function readThenResultToolOptions(userText = 'read please') {
  return {
    maxOutputTokens: 1024,
    responseFormat: responseFormatFromRegistry(),
    toolChoice: { type: 'tool', toolName: 'read_source' },
    tools: [readSourceToolDefinition()],
    prompt: [
      { role: 'system', content: READ_INSTRUCTIONS },
      { role: 'user', content: [{ type: 'text', text: userText }] },
    ],
  };
}

function readThenResultTerminalOptions({
  userText = 'go',
  toolCallId = 'call_abc123',
  readId = 'src-1',
  toolResultText = 'source content',
} = {}) {
  return {
    maxOutputTokens: 1024,
    responseFormat: responseFormatFromRegistry(),
    toolChoice: { type: 'none' },
    prompt: [
      { role: 'system', content: READ_INSTRUCTIONS },
      { role: 'user', content: [{ type: 'text', text: userText }] },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId,
            toolName: 'read_source',
            input: { id: readId },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId,
            toolName: 'read_source',
            output: { type: 'text', value: toolResultText },
          },
        ],
      },
    ],
  };
}

function priorToolCallReceipt(
  toolCallId = 'call_abc123',
  readId = 'src-1',
) {
  return {
    id: toolCallId,
    name: 'read_source',
    inputJson: `{"id":${JSON.stringify(readId)}}`,
  };
}

function assertPrepared(result) {
  assert.equal(result.kind, 'prepared');
  return result;
}

function assertRefused(result, code) {
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, code);
  assert.ok(!('body' in result));
  return result;
}

function assertNoForbiddenWireSubstrings(body) {
  assert.doesNotMatch(body, /parallel_tool_calls/);
  assert.doesNotMatch(body, /"fallback"\s*:\s*true/);
  assert.doesNotMatch(body, /allow_fallbacks":true/);
}

function assertStableKeyOrder(body, phase) {
  const modelIdx = body.indexOf('"model"');
  const messagesIdx = body.indexOf('"messages"');
  const maxTokensIdx = body.indexOf('"max_tokens"');
  const streamIdx = body.indexOf('"stream"');
  const providerIdx = body.indexOf('"provider"');
  assert.ok(modelIdx < messagesIdx);
  assert.ok(messagesIdx < maxTokensIdx);
  assert.ok(maxTokensIdx < streamIdx);
  assert.ok(streamIdx < providerIdx);
  if (phase === 'tool') {
    const toolsIdx = body.indexOf('"tools"');
    const toolChoiceIdx = body.indexOf('"tool_choice"');
    assert.ok(messagesIdx < toolsIdx);
    assert.ok(toolsIdx < toolChoiceIdx);
    assert.ok(toolChoiceIdx < maxTokensIdx);
    assert.equal(body.indexOf('"response_format"'), -1);
  } else {
    const responseFormatIdx = body.indexOf('"response_format"');
    assert.ok(messagesIdx < responseFormatIdx);
    assert.ok(responseFormatIdx < maxTokensIdx);
    assert.equal(body.indexOf('"tools"'), -1);
    assert.equal(body.indexOf('"tool_choice"'), -1);
  }
}

let fetchCalls = 0;
let originalFetch;

test.before(() => {
  originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    fetchCalls += 1;
    throw new Error('network forbidden in wire tests');
  };
});

test.after(() => {
  globalThis.fetch = originalFetch;
});

test('direct terminal literal body and SHA256', () => {
  const result = assertPrepared(
    prepareWire(
      wireInput({
        options: directTerminalOptions('hello'),
        phase: 'terminal',
        recipe: 'direct.v1',
      }),
    ),
  );
  assert.equal(result.body, LITERAL_DIRECT_BODY);
  assert.equal(result.sha256, LITERAL_DIRECT_SHA256);
  assert.equal(result.byteLength, Buffer.byteLength(LITERAL_DIRECT_BODY, 'utf8'));
  assertNoForbiddenWireSubstrings(result.body);
  assertStableKeyOrder(result.body, 'terminal');
});

test('read-then-result tool phase literal body and SHA256', () => {
  const result = assertPrepared(
    prepareWire(
      wireInput({
        options: readThenResultToolOptions(),
        phase: 'tool',
        recipe: 'read-then-result.v1',
      }),
    ),
  );
  assert.equal(result.body, LITERAL_TOOL_BODY);
  assert.equal(result.sha256, LITERAL_TOOL_SHA256);
  assertNoForbiddenWireSubstrings(result.body);
  assertStableKeyOrder(result.body, 'tool');
});

test('read-then-result terminal-after-tool literal body and SHA256', () => {
  const result = assertPrepared(
    prepareWire(
      wireInput({
        options: readThenResultTerminalOptions(),
        phase: 'terminal',
        recipe: 'read-then-result.v1',
        priorToolCall: priorToolCallReceipt(),
      }),
    ),
  );
  assert.equal(result.body, LITERAL_TERMINAL_AFTER_TOOL_BODY);
  assert.equal(result.sha256, LITERAL_TERMINAL_AFTER_TOOL_SHA256);
  assertNoForbiddenWireSubstrings(result.body);
  assertStableKeyOrder(result.body, 'terminal');
});

test('both SDK responseFormat shapes produce the same wire body', () => {
  const registryShape = assertPrepared(
    prepareWire(
      wireInput({
        options: directTerminalOptions('hello', responseFormatFromRegistry()),
        phase: 'terminal',
        recipe: 'direct.v1',
      }),
    ),
  );
  const inlineLiteralShape = assertPrepared(
    prepareWire(
      wireInput({
        options: directTerminalOptions('hello', responseFormatInlineLiteral()),
        phase: 'terminal',
        recipe: 'direct.v1',
      }),
    ),
  );
  assert.equal(inlineLiteralShape.body, registryShape.body);
  assert.equal(inlineLiteralShape.sha256, registryShape.sha256);
});

test('UTF-8 multibyte user text boundary', () => {
  const result = assertPrepared(
    prepareWire(
      wireInput({
        options: directTerminalOptions(MULTIBYTE_USER_TEXT),
        phase: 'terminal',
        recipe: 'direct.v1',
      }),
    ),
  );
  assert.ok(result.body.includes(MULTIBYTE_USER_TEXT));
  assert.equal(result.sha256, LITERAL_MULTIBYTE_SHA256);
  assert.equal(sha256Utf8(result.body), result.sha256);
});

test('changed user suffix changes the hash', () => {
  const baseline = assertPrepared(
    prepareWire(
      wireInput({
        options: directTerminalOptions('hello'),
        phase: 'terminal',
        recipe: 'direct.v1',
      }),
    ),
  );
  const changed = assertPrepared(
    prepareWire(
      wireInput({
        options: directTerminalOptions('hello!'),
        phase: 'terminal',
        recipe: 'direct.v1',
      }),
    ),
  );
  assert.notEqual(changed.sha256, baseline.sha256);
  assert.notEqual(changed.body, baseline.body);
});

test('one changed body byte changes the hash', () => {
  const mutated = `${LITERAL_DIRECT_BODY.slice(0, -2)}0}`;
  assert.notEqual(sha256Utf8(mutated), LITERAL_DIRECT_SHA256);
  assert.notEqual(mutated, LITERAL_DIRECT_BODY);
});

test('changed instructions refuse under pinned digest', () => {
  const result = prepareWire(
    wireInput({
      options: {
        ...directTerminalOptions('hello'),
        prompt: [
          { role: 'system', content: `${DIRECT_INSTRUCTIONS} ` },
          { role: 'user', content: [{ type: 'text', text: 'hello' }] },
        ],
      },
      phase: 'terminal',
      recipe: 'direct.v1',
    }),
  );
  assertRefused(result, 'prompt-invalid');
});

test('unexpected file part in user message', () => {
  const result = prepareWire(
    wireInput({
      options: {
        ...directTerminalOptions('ignored'),
        prompt: [
          { role: 'system', content: DIRECT_INSTRUCTIONS },
          {
            role: 'user',
            content: [{ type: 'file', data: 'Zm9v', mediaType: 'text/plain' }],
          },
        ],
      },
      phase: 'terminal',
      recipe: 'direct.v1',
    }),
  );
  assertRefused(result, 'file-part-refused');
});

test('provider-executed tool call refused', () => {
  const result = prepareWire(
    wireInput({
      options: {
        ...readThenResultTerminalOptions(),
        prompt: [
          { role: 'system', content: READ_INSTRUCTIONS },
          { role: 'user', content: [{ type: 'text', text: 'go' }] },
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call_abc123',
                toolName: 'read_source',
                providerExecuted: true,
                input: { id: 'src-1' },
              },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'call_abc123',
                toolName: 'read_source',
                output: { type: 'text', value: 'source content' },
              },
            ],
          },
        ],
      },
      phase: 'terminal',
      recipe: 'read-then-result.v1',
      priorToolCall: priorToolCallReceipt(),
    }),
  );
  assertRefused(result, 'provider-executed-refused');
});

test('extra header refused', () => {
  const result = prepareWire(
    wireInput({
      options: {
        ...directTerminalOptions('hello'),
        headers: { 'x-test': '1' },
      },
      phase: 'terminal',
      recipe: 'direct.v1',
    }),
  );
  assertRefused(result, 'headers-invalid');
});

test('extra forbidden option refused', () => {
  const result = prepareWire(
    wireInput({
      options: {
        ...directTerminalOptions('hello'),
        temperature: 0.2,
      },
      phase: 'terminal',
      recipe: 'direct.v1',
    }),
  );
  assertRefused(result, 'options-unknown-field');
});

test('response schema mismatch refused', () => {
  const result = prepareWire(
    wireInput({
      options: directTerminalOptions('hello', {
        type: 'json',
        name: RESULT_NAME,
        schema: {
          type: 'object',
          properties: {
            answer: { type: 'integer' },
          },
          required: ['answer'],
          additionalProperties: false,
        },
      }),
      phase: 'terminal',
      recipe: 'direct.v1',
    }),
  );
  assertRefused(result, 'response-format-invalid');
});

test('multiple tool definitions refused', () => {
  const result = prepareWire(
    wireInput({
      options: {
        ...readThenResultToolOptions(),
        tools: [readSourceToolDefinition(), readSourceToolDefinition()],
      },
      phase: 'tool',
      recipe: 'read-then-result.v1',
    }),
  );
  assertRefused(result, 'tools-invalid');
});

test('multiple assistant tool calls refused', () => {
  const result = prepareWire(
    wireInput({
      options: {
        ...readThenResultTerminalOptions(),
        prompt: [
          { role: 'system', content: READ_INSTRUCTIONS },
          { role: 'user', content: [{ type: 'text', text: 'go' }] },
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call_abc123',
                toolName: 'read_source',
                input: { id: 'src-1' },
              },
              {
                type: 'tool-call',
                toolCallId: 'call_abc124',
                toolName: 'read_source',
                input: { id: 'src-2' },
              },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'call_abc123',
                toolName: 'read_source',
                output: { type: 'text', value: 'source content' },
              },
            ],
          },
        ],
      },
      phase: 'terminal',
      recipe: 'read-then-result.v1',
      priorToolCall: priorToolCallReceipt(),
    }),
  );
  assertRefused(result, 'prompt-invalid');
});

test('mismatched prior tool receipt refused', () => {
  const result = prepareWire(
    wireInput({
      options: readThenResultTerminalOptions(),
      phase: 'terminal',
      recipe: 'read-then-result.v1',
      priorToolCall: {
        id: 'call_abc123',
        name: 'read_source',
        inputJson: '{"id":"other-id"}',
      },
    }),
  );
  assertRefused(result, 'prior-tool-call-invalid');
});

test('oversized exact UTF-8 wire refused without body', () => {
  const result = prepareWire(
    wireInput({
      options: directTerminalOptions('x'.repeat(32_500)),
      phase: 'terminal',
      recipe: 'direct.v1',
    }),
  );
  assertRefused(result, 'wire-too-large');
});

test('bad schema phase pairing does not construct a body', () => {
  const directToolPhase = prepareWire(
    wireInput({
      options: readThenResultToolOptions(),
      phase: 'tool',
      recipe: 'direct.v1',
    }),
  );
  assertRefused(directToolPhase, 'phase-recipe-mismatch');
});

test('modified source digest refused', () => {
  const result = prepareWire(
    wireInput({
      sourceDigest: '0'.repeat(64),
      options: directTerminalOptions('hello'),
      phase: 'terminal',
      recipe: 'direct.v1',
    }),
  );
  assertRefused(result, 'source-digest-mismatch');
});

test('modified tool identity refused', () => {
  const result = prepareWire(
    wireInput({
      options: {
        ...readThenResultToolOptions(),
        tools: [
          {
            ...readSourceToolDefinition(),
            name: 'read_other',
          },
        ],
      },
      phase: 'tool',
      recipe: 'read-then-result.v1',
    }),
  );
  assertRefused(result, 'tools-invalid');
});

test('prior oversized tool id refused', () => {
  const oversizedId = `call_${'a'.repeat(125)}`;
  const result = prepareWire(
    wireInput({
      options: readThenResultTerminalOptions({ toolCallId: oversizedId }),
      phase: 'terminal',
      recipe: 'read-then-result.v1',
      priorToolCall: priorToolCallReceipt(oversizedId),
    }),
  );
  assertRefused(result, 'prior-tool-call-invalid');
});

test('prior control-character tool id refused', () => {
  const controlId = 'call_\u0001bad';
  const result = prepareWire(
    wireInput({
      options: readThenResultTerminalOptions({ toolCallId: controlId }),
      phase: 'terminal',
      recipe: 'read-then-result.v1',
      priorToolCall: priorToolCallReceipt(controlId),
    }),
  );
  assertRefused(result, 'prior-tool-call-invalid');
});

test('prepareWire never performs network I/O', () => {
  assertPrepared(
    prepareWire(
      wireInput({
        options: directTerminalOptions('hello'),
        phase: 'terminal',
        recipe: 'direct.v1',
      }),
    ),
  );
  assertPrepared(
    prepareWire(
      wireInput({
        options: readThenResultToolOptions(),
        phase: 'tool',
        recipe: 'read-then-result.v1',
      }),
    ),
  );
  assert.equal(fetchCalls, 0);
});
