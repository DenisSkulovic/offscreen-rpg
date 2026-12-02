import { createHash } from 'node:crypto';
import { canonicalJson } from './canonical-json.js';
import {
  E1_RECIPE_REGISTRY,
} from './recipe-contract.js';
import { inferenceRoute } from '../routing/route.js';
import {
  validateHeaders,
  validateOptionKeys,
  validateRegistryToolDefinition,
  validateResponseFormat,
  validateTerminalTools,
  validateToolChoice,
} from './options.js';
import {
  buildMessages,
  parsePrompt,
  validatePriorToolCall,
} from './messages.js';
import type {
  PrepareWireInput,
  PrepareWireResult,
  WireComponentHashes,
  WireRefusalCode,
} from './wire-types.js';

export type {
  PreparedWire,
  PrepareWireInput,
  PrepareWireResult,
  PriorToolCall,
  RecipeId,
  WireComponentHashes,
  WirePhase,
  WireRefusalCode,
} from './wire-types.js';

const textEncoder = new TextEncoder();

export const E1_PINNED_SOURCE_DIGEST =
  '05a48763efdad0f56f43a62e65b811d1422f04788eff08a45b6e1333d5d357ae';

const MAX_WIRE_UTF8_BYTES = 32_768;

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

function refuse(code: WireRefusalCode): PrepareWireResult {
  return { kind: 'refused', code };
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
  if (parsedPrompt.ok === false) {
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