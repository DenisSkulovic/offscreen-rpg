import type { LanguageModelV4CallOptions } from '@ai-sdk/provider';
import { canonicalJson } from './canonical-json.js';
import { E1_RECIPE_REGISTRY } from './recipe-contract.js';
import { isPlainDataObject } from './data.js';
import type { RecipeId, WirePhase, WireRefusalCode } from './wire-types.js';

export const ALLOWED_OPTION_KEYS = new Set([
  'prompt',
  'maxOutputTokens',
  'responseFormat',
  'toolChoice',
  'tools',
  'headers',
  'abortSignal',
  'providerOptions',
]);

export const FORBIDDEN_OPTION_KEYS = [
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

function schemasEqual(left: unknown, right: unknown): boolean {
  try {
    return canonicalJson(left) === canonicalJson(right);
  } catch {
    return false;
  }
}

export function validateOptionKeys(
  options: LanguageModelV4CallOptions,
): WireRefusalCode | null {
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

export function validateHeaders(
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

export function validateResponseFormat(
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

export function validateToolChoice(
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

export function validateRegistryToolDefinition(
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

export function validateTerminalTools(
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