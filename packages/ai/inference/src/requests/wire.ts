import { createHash } from 'node:crypto';
import type { LanguageModelV4CallOptions } from '@ai-sdk/provider';
import { canonicalJson } from './canonical-json.js';
import {
  E1_RECIPE_REGISTRY,
  isToolCallId,
  validateReadArguments,
} from './recipe-contract.js';
import { inferenceRoute } from '../routing/route.js';

const textEncoder = new TextEncoder();

export const E1_PINNED_SOURCE_DIGEST =
  '05a48763efdad0f56f43a62e65b811d1422f04788eff08a45b6e1333d5d357ae';

const MAX_WIRE_UTF8_BYTES = 32_768;

const ALLOWED_OPTION_KEYS = new Set([
  'prompt',
  'maxOutputTokens',
  'responseFormat',
  'toolChoice',
  'tools',
  'headers',
  'abortSignal',
  'providerOptions',
]);

const FORBIDDEN_OPTION_KEYS = [
  'temperature',
  'stopSequences',
  'topP',
  'topK',
  'presencePenalty',
  'frequencyPenalty',
  'seed',
  'reasoning',
  'includeRawChunks',
] as const;

const READ_RESULT_MAX_UTF8_BYTES = 8_192;

export type RecipeId = 'direct.v1' | 'read-then-result.v1';

export type WirePhase = 'tool' | 'terminal';

export type PriorToolCall = {
  readonly id: string;
  readonly name: string;
  readonly inputJson: string;
};

export type WireComponentHashes = {
  readonly messages: string;
  readonly provider: string;
  readonly tools?: string;
  readonly response_format?: string;
};

export type PreparedWire = {
  readonly kind: 'prepared';
  readonly body: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly componentHashes: WireComponentHashes;
};

export type WireRefusalCode =
  | 'source-digest-mismatch'
  | 'recipe-unknown'
  | 'phase-recipe-mismatch'
  | 'prior-tool-call-required'
  | 'prior-tool-call-forbidden'
  | 'options-unknown-field'
  | 'options-forbidden-field'
  | 'options-provider-options-refused'
  | 'max-output-tokens-invalid'
  | 'response-format-invalid'
  | 'tool-choice-invalid'
  | 'tools-invalid'
  | 'headers-invalid'
  | 'prompt-invalid'
  | 'prior-tool-call-invalid'
  | 'file-part-refused'
  | 'provider-executed-refused'
  | 'provider-options-refused'
  | 'wire-too-large';

export type PrepareWireResult =
  | PreparedWire
  | { readonly kind: 'refused'; readonly code: WireRefusalCode };

export type PrepareWireInput = {
  readonly options: LanguageModelV4CallOptions;
  readonly phase: WirePhase;
  readonly recipe: RecipeId;
  readonly sourceDigest: string;
  readonly priorToolCall: PriorToolCall | null;
  readonly byteLimit: number;
};

const FIXED_PROVIDER = {
  only: ['openai'],
  order: ['openai'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
  max_price: {
    prompt: 0.15,
    completion: 0.6,
    request: 0,
  },
} as const;

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

function sha256Utf8(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function isPlainDataObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function refuse(code: WireRefusalCode): PrepareWireResult {
  return { kind: 'refused', code };
}

function hasOwnDataValue(
  value: Record<string, unknown>,
  key: string,
): boolean {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return (
    descriptor !== undefined &&
    Object.hasOwn(descriptor, 'value') &&
    descriptor.value !== undefined
  );
}

function validateOptionKeys(options: LanguageModelV4CallOptions): WireRefusalCode | null {
  for (const key of Object.keys(options)) {
    if (!ALLOWED_OPTION_KEYS.has(key)) {
      return 'options-unknown-field';
    }
  }
  for (const key of FORBIDDEN_OPTION_KEYS) {
    if (
      Object.prototype.hasOwnProperty.call(options, key) &&
      options[key as keyof LanguageModelV4CallOptions] !== undefined
    ) {
      return 'options-forbidden-field';
    }
  }
  if (options.providerOptions !== undefined) {
    if (!isPlainDataObject(options.providerOptions)) {
      return 'options-provider-options-refused';
    }
    if (Object.keys(options.providerOptions).length > 0) {
      return 'options-provider-options-refused';
    }
  }
  return null;
}

function validateHeaders(
  headers: LanguageModelV4CallOptions['headers'],
): WireRefusalCode | null {
  if (headers === undefined) {
    return null;
  }
  if (!isPlainDataObject(headers)) {
    return 'headers-invalid';
  }
  for (const key of Object.keys(headers)) {
  const normalized = key.toLowerCase();
    if (normalized !== 'user-agent') {
      return 'headers-invalid';
    }
    const value = headers[key];
    if (value !== undefined && typeof value !== 'string') {
      return 'headers-invalid';
    }
  }
  return null;
}

function schemasEqual(left: unknown, right: unknown): boolean {
  try {
    return canonicalJson(left) === canonicalJson(right);
  } catch {
    return false;
  }
}

function validateResponseFormat(
  responseFormat: LanguageModelV4CallOptions['responseFormat'],
): WireRefusalCode | null {
  if (responseFormat === undefined) {
    return 'response-format-invalid';
  }
  if (responseFormat.type !== 'json') {
    return 'response-format-invalid';
  }
  if (responseFormat.name !== E1_RECIPE_REGISTRY.result.name) {
    return 'response-format-invalid';
  }
  if (!schemasEqual(responseFormat.schema, E1_RECIPE_REGISTRY.result.schema)) {
    return 'response-format-invalid';
  }
  if (
    'description' in responseFormat &&
    responseFormat.description !== undefined
  ) {
    return 'response-format-invalid';
  }
  return null;
}

function validateToolChoice(
  phase: WirePhase,
  recipeId: RecipeId,
  toolChoice: LanguageModelV4CallOptions['toolChoice'],
): WireRefusalCode | null {
  if (phase === 'tool') {
    if (recipeId !== 'read-then-result.v1') {
      return 'tool-choice-invalid';
    }
    if (
      toolChoice === undefined ||
      toolChoice.type !== 'tool' ||
      toolChoice.toolName !== 'read_source'
    ) {
      return 'tool-choice-invalid';
    }
    return null;
  }
  if (
    toolChoice === undefined ||
    toolChoice.type !== 'none'
  ) {
    return 'tool-choice-invalid';
  }
  return null;
}

function validateRegistryToolDefinition(
  tools: LanguageModelV4CallOptions['tools'],
): WireRefusalCode | null {
  if (tools === undefined) {
    return 'tools-invalid';
  }
  if (!Array.isArray(tools) || tools.length !== 1) {
    return 'tools-invalid';
  }
  const tool = tools[0];
  if (tool === undefined || tool.type !== 'function') {
    return 'tools-invalid';
  }
  const recipe = E1_RECIPE_REGISTRY.recipes.find(
    (entry) => entry.id === 'read-then-result.v1',
  );
  if (recipe === undefined || recipe.tool === null) {
    return 'tools-invalid';
  }
  if (tool.name !== recipe.tool.name) {
    return 'tools-invalid';
  }
  if (tool.description !== recipe.tool.description) {
    return 'tools-invalid';
  }
  if (tool.strict !== true) {
    return 'tools-invalid';
  }
  if (!schemasEqual(tool.inputSchema, recipe.tool.schema)) {
    return 'tools-invalid';
  }
  if (tool.inputExamples !== undefined && tool.inputExamples.length > 0) {
    return 'tools-invalid';
  }
  if (tool.providerOptions !== undefined) {
    return 'provider-options-refused';
  }
  return null;
}

function validateTerminalTools(
  tools: LanguageModelV4CallOptions['tools'],
  recipeId: RecipeId,
): WireRefusalCode | null {
  if (recipeId === 'direct.v1') {
    if (tools !== undefined && tools.length > 0) {
      return 'tools-invalid';
    }
    return null;
  }
  if (tools !== undefined && tools.length > 0) {
    return 'tools-invalid';
  }
  return null;
}

function hasForbiddenPartProviderOptions(value: unknown): boolean {
  if (!isPlainDataObject(value)) {
    return false;
  }
  if (hasOwnDataValue(value, 'providerOptions')) {
    return true;
  }
  return false;
}

function extractUserText(
  content: unknown,
): { ok: true; text: string } | { ok: false; code: WireRefusalCode } {
  if (!Array.isArray(content)) {
    return { ok: false, code: 'prompt-invalid' };
  }
  const parts: string[] = [];
  for (const part of content) {
    if (!isPlainDataObject(part) || part.type !== 'text') {
      return { ok: false, code: 'file-part-refused' };
    }
    if (hasForbiddenPartProviderOptions(part)) {
      return { ok: false, code: 'provider-options-refused' };
    }
    if (typeof part.text !== 'string') {
      return { ok: false, code: 'prompt-invalid' };
    }
    parts.push(part.text);
  }
  if (parts.length === 0) {
    return { ok: false, code: 'prompt-invalid' };
  }
  return { ok: true, text: parts.join('') };
}

type ParsedPrompt = {
  systemText: string;
  userText: string;
  assistantToolCall: {
    toolCallId: string;
    toolName: string;
    inputJson: string;
  } | null;
  toolResultText: string | null;
};

function parsePrompt(
  prompt: LanguageModelV4CallOptions['prompt'],
  phase: WirePhase,
  recipeId: RecipeId,
): { ok: true; value: ParsedPrompt } | { ok: false; code: WireRefusalCode } {
  if (!Array.isArray(prompt)) {
    return { ok: false, code: 'prompt-invalid' };
  }

  const expectedLength =
    phase === 'tool' ? 2 : recipeId === 'read-then-result.v1' ? 4 : 2;

  if (prompt.length !== expectedLength) {
    return { ok: false, code: 'prompt-invalid' };
  }

  const systemMessage = prompt[0];
  if (
    systemMessage === undefined ||
    systemMessage.role !== 'system' ||
    typeof systemMessage.content !== 'string' ||
    hasForbiddenPartProviderOptions(systemMessage)
  ) {
    return { ok: false, code: 'prompt-invalid' };
  }

  const userMessage = prompt[1];
  if (
    userMessage === undefined ||
    userMessage.role !== 'user' ||
    hasForbiddenPartProviderOptions(userMessage)
  ) {
    return { ok: false, code: 'prompt-invalid' };
  }
  const userText = extractUserText(userMessage.content);
  if (!userText.ok) {
    return userText;
  }

  let assistantToolCall: ParsedPrompt['assistantToolCall'] = null;
  let toolResultText: string | null = null;

  if (phase === 'terminal' && recipeId === 'read-then-result.v1') {
    const assistantMessage = prompt[2];
    if (
      assistantMessage === undefined ||
      assistantMessage.role !== 'assistant' ||
      hasForbiddenPartProviderOptions(assistantMessage) ||
      !Array.isArray(assistantMessage.content) ||
      assistantMessage.content.length !== 1
    ) {
      return { ok: false, code: 'prompt-invalid' };
    }
    const callPart = assistantMessage.content[0];
    if (
      !isPlainDataObject(callPart) ||
      callPart.type !== 'tool-call' ||
      hasForbiddenPartProviderOptions(callPart)
    ) {
      return { ok: false, code: 'prompt-invalid' };
    }
    if (callPart.providerExecuted === true) {
      return { ok: false, code: 'provider-executed-refused' };
    }
    if (
      typeof callPart.toolCallId !== 'string' ||
      typeof callPart.toolName !== 'string'
    ) {
      return { ok: false, code: 'prompt-invalid' };
    }
    if (!isToolCallId(callPart.toolCallId)) {
      return { ok: false, code: 'prior-tool-call-invalid' };
    }
    if (callPart.toolName !== 'read_source') {
      return { ok: false, code: 'prior-tool-call-invalid' };
    }
    if (!validateReadArguments(callPart.input)) {
      return { ok: false, code: 'prior-tool-call-invalid' };
    }
    let inputJson: string;
    try {
      inputJson = canonicalJson(callPart.input);
    } catch {
      return { ok: false, code: 'prior-tool-call-invalid' };
    }
    assistantToolCall = {
      toolCallId: callPart.toolCallId,
      toolName: callPart.toolName,
      inputJson,
    };

    const toolMessage = prompt[3];
    if (
      toolMessage === undefined ||
      toolMessage.role !== 'tool' ||
      hasForbiddenPartProviderOptions(toolMessage) ||
      !Array.isArray(toolMessage.content) ||
      toolMessage.content.length !== 1
    ) {
      return { ok: false, code: 'prompt-invalid' };
    }
    const resultPart = toolMessage.content[0];
    if (
      !isPlainDataObject(resultPart) ||
      resultPart.type !== 'tool-result' ||
      hasForbiddenPartProviderOptions(resultPart)
    ) {
      return { ok: false, code: 'prompt-invalid' };
    }
    if (
      resultPart.toolCallId !== assistantToolCall.toolCallId ||
      resultPart.toolName !== assistantToolCall.toolName
    ) {
      return { ok: false, code: 'prior-tool-call-invalid' };
    }
    const output = resultPart.output;
    if (
      !isPlainDataObject(output) ||
      output.type !== 'text' ||
      typeof output.value !== 'string' ||
      hasForbiddenPartProviderOptions(output)
    ) {
      return { ok: false, code: 'prompt-invalid' };
    }
    if (utf8ByteLength(output.value) > READ_RESULT_MAX_UTF8_BYTES) {
      return { ok: false, code: 'prompt-invalid' };
    }
    toolResultText = output.value;
  }

  return {
    ok: true,
    value: {
      systemText: systemMessage.content,
      userText: userText.text,
      assistantToolCall,
      toolResultText,
    },
  };
}

function validatePriorToolCall(
  priorToolCall: PriorToolCall | null,
  assistantToolCall: ParsedPrompt['assistantToolCall'],
): WireRefusalCode | null {
  if (assistantToolCall === null) {
    if (priorToolCall !== null) {
      return 'prior-tool-call-forbidden';
    }
    return null;
  }
  if (priorToolCall === null) {
    return 'prior-tool-call-required';
  }
  if (!isToolCallId(priorToolCall.id)) {
    return 'prior-tool-call-invalid';
  }
  if (
    priorToolCall.id !== assistantToolCall.toolCallId ||
    priorToolCall.name !== assistantToolCall.toolName ||
    priorToolCall.name !== 'read_source' ||
    priorToolCall.inputJson !== assistantToolCall.inputJson
  ) {
    return 'prior-tool-call-invalid';
  }
  return null;
}

type OpenRouterMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | {
      role: 'assistant';
      content: null;
      tool_calls: Array<{
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }>;
    }
  | { role: 'tool'; tool_call_id: string; content: string };

function buildMessages(
  parsed: ParsedPrompt,
  phase: WirePhase,
  recipeId: RecipeId,
): OpenRouterMessage[] {
  const messages: OpenRouterMessage[] = [
    { role: 'system', content: parsed.systemText },
    { role: 'user', content: parsed.userText },
  ];
  if (phase === 'terminal' && recipeId === 'read-then-result.v1') {
    const call = parsed.assistantToolCall;
    const result = parsed.toolResultText;
    if (call === null || result === null) {
      throw new Error('unexpected prompt state');
    }
    messages.push({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: call.toolCallId,
          type: 'function',
          function: {
            name: call.toolName,
            arguments: call.inputJson,
          },
        },
      ],
    });
    messages.push({
      role: 'tool',
      tool_call_id: call.toolCallId,
      content: result,
    });
  }
  return messages;
}

function buildToolsPayload():
  | [
      {
        type: 'function';
        function: {
          name: string;
          description: string;
          parameters: unknown;
          strict: true;
        };
      },
    ]
  | null {
  const recipe = E1_RECIPE_REGISTRY.recipes.find(
    (entry) => entry.id === 'read-then-result.v1',
  );
  if (recipe === undefined || recipe.tool === null) {
    return null;
  }
  return [
    {
      type: 'function',
      function: {
        name: recipe.tool.name,
        description: recipe.tool.description,
        parameters: recipe.tool.schema,
        strict: true,
      },
    },
  ];
}

function buildResponseFormatPayload(): {
  type: 'json_schema';
  json_schema: {
    name: string;
    strict: true;
    schema: unknown;
  };
} {
  return {
    type: 'json_schema',
    json_schema: {
      name: E1_RECIPE_REGISTRY.result.name,
      strict: true,
      schema: E1_RECIPE_REGISTRY.result.schema,
    },
  };
}

type WireBody = Record<string, unknown>;

function serializeWireBody(body: WireBody): string {
  return JSON.stringify(body);
}

export function prepareWire(input: PrepareWireInput): PrepareWireResult {
  if (input.sourceDigest !== E1_PINNED_SOURCE_DIGEST) {
    return refuse('source-digest-mismatch');
  }

  const recipeEntry = E1_RECIPE_REGISTRY.recipes.find(
    (entry) => entry.id === input.recipe,
  );
  if (recipeEntry === undefined) {
    return refuse('recipe-unknown');
  }

  const recipeHasToolPhase = (recipeEntry.phases as readonly string[]).includes(
    'tool',
  );

  if (input.phase === 'tool') {
    if (!recipeHasToolPhase) {
      return refuse('phase-recipe-mismatch');
    }
    if (input.priorToolCall !== null) {
      return refuse('prior-tool-call-forbidden');
    }
  } else if (recipeHasToolPhase) {
    if (input.priorToolCall === null) {
      return refuse('prior-tool-call-required');
    }
  } else if (input.priorToolCall !== null) {
    return refuse('prior-tool-call-forbidden');
  }

  const optionKeyError = validateOptionKeys(input.options);
  if (optionKeyError !== null) {
    return refuse(optionKeyError);
  }

  if (input.options.maxOutputTokens !== 1024) {
    return refuse('max-output-tokens-invalid');
  }

  const responseFormatError = validateResponseFormat(input.options.responseFormat);
  if (responseFormatError !== null) {
    return refuse(responseFormatError);
  }

  const toolChoiceError = validateToolChoice(
    input.phase,
    input.recipe,
    input.options.toolChoice,
  );
  if (toolChoiceError !== null) {
    return refuse(toolChoiceError);
  }

  if (input.phase === 'tool') {
    const toolsError = validateRegistryToolDefinition(input.options.tools);
    if (toolsError !== null) {
      return refuse(toolsError);
    }
  } else {
    const toolsError = validateTerminalTools(input.options.tools, input.recipe);
    if (toolsError !== null) {
      return refuse(toolsError);
    }
  }

  const headersError = validateHeaders(input.options.headers);
  if (headersError !== null) {
    return refuse(headersError);
  }

  const parsedPrompt = parsePrompt(
    input.options.prompt,
    input.phase,
    input.recipe,
  );
  if (!parsedPrompt.ok) {
    return refuse(parsedPrompt.code);
  }

  if (parsedPrompt.value.systemText !== recipeEntry.instructions) {
    return refuse('prompt-invalid');
  }

  const priorError = validatePriorToolCall(
    input.priorToolCall,
    parsedPrompt.value.assistantToolCall,
  );
  if (priorError !== null) {
    return refuse(priorError);
  }

  const messages = buildMessages(
    parsedPrompt.value,
    input.phase,
    input.recipe,
  );

  const provider = { ...FIXED_PROVIDER };
  const responseFormat = buildResponseFormatPayload();

  let body: WireBody;
  let componentHashes: WireComponentHashes;

  if (input.phase === 'tool') {
    const tools = buildToolsPayload();
    if (tools === null) {
      return refuse('tools-invalid');
    }
    body = {
      model: inferenceRoute.model,
      messages,
      tools,
      tool_choice: {
        type: 'function',
        function: { name: 'read_source' },
      },
      max_tokens: 1024,
      stream: false,
      provider,
    };
    componentHashes = {
      messages: sha256Utf8(canonicalJson(messages)),
      provider: sha256Utf8(canonicalJson(provider)),
      tools: sha256Utf8(canonicalJson(tools)),
    };
  } else {
    body = {
      model: inferenceRoute.model,
      messages,
      response_format: responseFormat,
      max_tokens: 1024,
      stream: false,
      provider,
    };
    componentHashes = {
      messages: sha256Utf8(canonicalJson(messages)),
      provider: sha256Utf8(canonicalJson(provider)),
      response_format: sha256Utf8(canonicalJson(responseFormat)),
    };
  }

  const serialized = serializeWireBody(body);
  const byteLength = utf8ByteLength(serialized);
  const effectiveLimit = Math.min(input.byteLimit, MAX_WIRE_UTF8_BYTES);
  if (byteLength > effectiveLimit) {
    return refuse('wire-too-large');
  }

  return {
    kind: 'prepared',
    body: serialized,
    byteLength,
    sha256: sha256Utf8(serialized),
    componentHashes,
  };
}
